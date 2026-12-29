"""The verifier: retrieve, compare, aggregate, explain. Every quoted word comes from the corpus."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from urllib.parse import quote as percent_encode

import numpy as np

from ..config import NEI, REFUTES, SUPPORTS
from ..corpus.text import Unit, clean, evidence_units, sentences, windows
from ..retrieval.hybrid import Hit, HybridRetriever, Mode
from .aggregate import Calibration, decide, relevance_weight, stance_scores
from .nli import CONTRADICT, ENTAIL, NLIModel

MIN_CLAIM_CHARS, MAX_CLAIM_CHARS = 12, 400
PASSAGES_READ = 5
# The document page behind these links does not contain the control text, so a text fragment would not match.
_NO_TEXT_FRAGMENT = frozenset({"nist-800-53", "nist-800-218"})


class ClaimError(ValueError):
    """The input cannot be checked as a claim. The message is safe to show to users."""


def validate_claim(text: str) -> str:
    claim = clean(text)
    if len(claim) < MIN_CLAIM_CHARS or len(claim.split()) < 3:
        raise ClaimError("Write the claim as a full sentence, for example: MD5 is safe for storing passwords.")
    if len(claim) > MAX_CLAIM_CHARS:
        raise ClaimError(f"Keep one claim under {MAX_CLAIM_CHARS} characters. Split longer text into single statements.")
    if claim.endswith("?"):
        raise ClaimError("This is a question. Write it as a statement that can be true or false.")
    return claim


def split_claims(text: str, limit: int = 8) -> list[str]:
    """Checkable sentences of a longer text. Questions, headings and fragments are skipped."""
    claims: list[str] = []
    for line in text.splitlines():
        for sentence in sentences(clean(re.sub(r"^\s*(?:[-*•]|\d+[.)])\s+", "", line))):
            try:
                claim = validate_claim(sentence)
            except ClaimError:
                continue
            if claim not in claims:
                claims.append(claim)
    return claims[:limit]


@dataclass
class ReadPassage:
    """A retrieved passage with the NLI result for each of its windows."""

    hit: Hit
    units: list[Unit]
    spans: list[range]
    probabilities: np.ndarray  # (windows, 3)
    relevance: float | None

    def strongest(self, column: int) -> int:
        return int(self.probabilities[:, column].argmax())


class Verifier:
    def __init__(
        self, retriever: HybridRetriever, nli: NLIModel, calibration: Calibration, *, mode: Mode = "hybrid+rerank"
    ) -> None:
        self.retriever, self.nli, self.calibration, self.mode = retriever, nli, calibration, mode

    def read(self, claim: str, hits: list[Hit]) -> list[ReadPassage]:
        """Compare the claim with every window of the retrieved passages, in one NLI batch."""
        read, premises = [], []
        for hit in hits:
            units = evidence_units(hit.passage["text"])
            parts = windows(units)
            premises.extend(text for text, _ in parts)
            relevance = hit.score if self.mode == "hybrid+rerank" else None
            read.append(ReadPassage(hit, units, [span for _, span in parts], np.empty((0, 3)), relevance))
        probabilities = self.nli.predict(premises, claim)
        start = 0
        for item in read:
            item.probabilities = probabilities[start : start + len(item.spans)]
            start += len(item.spans)
        return [item for item in read if item.spans]

    @staticmethod
    def scores(read: list[ReadPassage]) -> tuple[float, float]:
        if not read:
            return 0.0, 0.0
        relevance = [item.relevance for item in read for _ in item.spans]
        return stance_scores(np.concatenate([item.probabilities for item in read]), relevance)

    def verify(self, text: str) -> dict:
        claim = validate_claim(text)
        started = time.perf_counter()
        hits = self.retriever.search(claim, PASSAGES_READ, self.mode)
        retrieved = time.perf_counter()
        read = self.read(claim, hits)
        support, refute = self.scores(read)
        verdict, probabilities = decide(support, refute, self.calibration)
        evidence = self._evidence(claim, read, verdict)
        finished = time.perf_counter()
        conflicting = min(support, refute) > self.calibration.abstain
        return {
            "claim": claim,
            "verdict": verdict,
            "confidence": round(probabilities[verdict], 4),
            "probabilities": {k: round(v, 4) for k, v in probabilities.items()},
            "conflicting_evidence": conflicting,
            "explanation": explain(verdict, evidence, conflicting),
            "evidence": evidence,
            "timing_ms": {
                "retrieval": round((retrieved - started) * 1000),
                "reading": round((finished - retrieved) * 1000),
                "total": round((finished - started) * 1000),
            },
        }

    def _evidence(self, claim: str, read: list[ReadPassage], verdict: str) -> list[dict]:
        """One citation per passage, those that decided the verdict first."""
        rows = []
        quotes = self._best_quotes(claim, read)
        for item, (stance, strength, quote) in zip(read, quotes, strict=True):
            passage = item.hit.passage
            rows.append(
                {
                    "passage_id": passage["id"], "source": passage["source"], "title": passage["title"],
                    "section": passage["section"], "stance": stance, "strength": round(strength, 4),
                    "relevance": round(relevance_weight(item.relevance), 4), "quote": quote,
                    "passage": passage["text"], "url": passage["url"], "quote_url": quote_url(passage, quote),
                    "version": passage["version"], "license": passage["license"],
                }
            )
        if verdict == NEI:
            return sorted(rows, key=lambda r: -r["relevance"])
        order = {verdict: 0, "RELATED": 2}
        return sorted(rows, key=lambda r: (order.get(r["stance"], 1), -r["strength"], -r["relevance"]))

    def _best_quotes(self, claim: str, read: list[ReadPassage]) -> list[tuple[str, float, str]]:
        """For each passage: its stance, how strong it is, and the single sentence that carries it."""
        chosen: list[tuple[str, float, int, list[Unit]]] = []
        for item in read:
            weight = relevance_weight(item.relevance)
            support, refute = item.probabilities[:, ENTAIL].max() * weight, item.probabilities[:, CONTRADICT].max() * weight
            column, stance = (ENTAIL, SUPPORTS) if support >= refute else (CONTRADICT, REFUTES)
            strength = float(max(support, refute))
            if strength < self.calibration.abstain:
                stance = "RELATED"
            chosen.append((stance, strength, column, [item.units[i] for i in item.spans[item.strongest(column)]]))
        # Score the sentences of each winning window on their own, again in one batch.
        single = self.nli.predict([u.text for *_, units in chosen for u in units], claim)
        result, start = [], 0
        for stance, strength, column, units in chosen:
            best = int(single[start : start + len(units), column].argmax())
            start += len(units)
            result.append((stance, strength, units[best].quote))
        return result


def quote_url(passage: dict, quote: str) -> str:
    """Link that opens the source and highlights the quote in browsers with text-fragment support."""
    if passage["source"] in _NO_TEXT_FRAGMENT:
        return passage["url"]
    words = quote.split()
    parts = [" ".join(words)] if len(words) <= 10 else [" ".join(words[:5]), " ".join(words[-5:])]
    fragment = ",".join(percent_encode(p, safe="").replace("-", "%2D") for p in parts)
    return f"{passage['url']}{'' if '#' in passage['url'] else '#'}:~:text={fragment}"


def explain(verdict: str, evidence: list[dict], conflicting: bool) -> str:
    """A fixed sentence pattern around verbatim quotes. No text is generated by a language model."""
    if not evidence:
        return "No passage in the knowledge base matches this claim, so it cannot be judged."
    top = evidence[0]
    where = f"{top['title']}, section “{top['section']}”"
    if verdict == NEI:
        return (
            f"No retrieved passage settles this claim. The closest one is in {where}: “{top['quote']}” "
            "It neither confirms nor contradicts the claim clearly enough. This is a statement about the knowledge "
            "base, not proof that the claim is false."
        )
    verb = "supports" if verdict == SUPPORTS else "contradicts"
    text = f"The strongest evidence {verb} the claim. {where} states: “{top['quote']}”"
    others = sum(1 for e in evidence[1:] if e["stance"] == verdict)
    if others:
        text += f" {others} more retrieved passage{'s' if others > 1 else ''} point{'' if others > 1 else 's'} the same way."
    if conflicting:
        text += " Other passages point the opposite way, so read the evidence before relying on this verdict."
    return text
