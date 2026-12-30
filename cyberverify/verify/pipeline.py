"""The verifier: retrieve, compare, aggregate, explain. Every quoted word comes from the corpus."""

from __future__ import annotations

import re
import time
from dataclasses import dataclass
from urllib.parse import quote as percent_encode

import numpy as np

from ..config import NEI, REFUTES, SUPPORTS
from ..corpus.text import Unit, clean, evidence_units, sentences
from ..retrieval.hybrid import Hit, HybridRetriever, Mode
from .aggregate import Calibration, decide, relevance_weight, stance_scores
from .nli import CONTRADICT, ENTAIL, NLIModel

MIN_CLAIM_CHARS, MAX_CLAIM_CHARS = 12, 400
PASSAGES_READ = 5
# The document page behind these links does not contain the control text, so a text fragment would not match.
_NO_TEXT_FRAGMENT = frozenset({"nist-800-53", "nist-800-218"})


_BULLET = re.compile(r"^\s*(?:[-*•]|\d+[.)])\s+")
_END_MARK = re.compile(r"[.!?;:…][\"'”’)\]]*$")
MAX_HEADING_WORDS = 8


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
    lines = [line for line in text.splitlines() if line.strip()]
    for line in lines:
        body = clean(_BULLET.sub("", line))
        # A short line without an end mark is a heading, unless it is a list item or the whole text.
        if len(lines) > 1 and body == clean(line) and len(body.split()) <= MAX_HEADING_WORDS and not _END_MARK.search(body):
            continue
        for sentence in sentences(body):
            try:
                claim = validate_claim(sentence)
            except ClaimError:
                continue
            if claim not in claims:
                claims.append(claim)
    return claims[:limit]


@dataclass
class ReadPassage:
    """A retrieved passage with the NLI result: P(entail), P(contradict), P(neutral)."""

    hit: Hit
    probabilities: np.ndarray
    relevance: float | None


class Verifier:
    def __init__(
        self, retriever: HybridRetriever, nli: NLIModel, calibration: Calibration, *, mode: Mode = "hybrid+rerank"
    ) -> None:
        self.retriever, self.nli, self.calibration, self.mode = retriever, nli, calibration, mode

    def read(self, claim: str, hits: list[Hit]) -> list[ReadPassage]:
        """Compare the claim with every retrieved passage, in one NLI batch."""
        probabilities = self.nli.predict([hit.passage["text"].replace("\n", " ") for hit in hits], claim)
        reranked = self.mode == "hybrid+rerank"
        return [ReadPassage(hit, row, hit.score if reranked else None) for hit, row in zip(hits, probabilities, strict=True)]

    @staticmethod
    def scores(read: list[ReadPassage]) -> tuple[float, float]:
        if not read:
            return 0.0, 0.0
        return stance_scores(np.array([item.probabilities for item in read]), [item.relevance for item in read])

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
        conflicting = {SUPPORTS, REFUTES} <= {item["stance"] for item in evidence}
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
        """One citation per passage: the deciding one, the strongest against it, then the rest."""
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
        rows.sort(key=lambda r: (order.get(r["stance"], 1), -r["strength"], -r["relevance"]))
        against = next((i for i, r in enumerate(rows) if order.get(r["stance"], 1) == 1), None)
        if against:
            rows.insert(1, rows.pop(against))
        return rows

    def _best_quotes(self, claim: str, read: list[ReadPassage]) -> list[tuple[str, float, str]]:
        """For each passage: its stance, how strong it is, and the single sentence that carries it."""
        chosen: list[tuple[str, float, int, list[Unit]]] = []
        for item in read:
            support, refute = item.probabilities[[ENTAIL, CONTRADICT]] * relevance_weight(item.relevance)
            column, stance = (ENTAIL, SUPPORTS) if support >= refute else (CONTRADICT, REFUTES)
            strength = float(max(support, refute))
            text = item.hit.passage["text"]
            chosen.append((stance if strength >= self.calibration.abstain else "RELATED", strength, column, evidence_units(text) or [Unit(text, text)]))
        # The verdict comes from whole passages. Single sentences are scored only to pick what to highlight.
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
