"""Evaluation: retrieval, verdicts, ablation, baselines, calibration and errors.

Protocol
  1. Every number that can be tuned (abstain threshold, temperature) is fitted on `dev`, separately
     for each retrieval mode so that no ablation arm is handicapped by another arm's settings.
  2. `test`, `challenge` and `absolute` are only ever scored with those settings.
  3. Retrieval always searches the full corpus and never sees the cited passages.
"""

from __future__ import annotations

import hashlib
import json
import time
from collections import defaultdict
from pathlib import Path

import numpy as np

from .. import config as c
from ..retrieval.hybrid import MODES, Hit, HybridRetriever
from ..verify.aggregate import Calibration, class_probabilities, decide, fit, negative_log_likelihood
from ..verify.nli import NLIModel
from ..verify.pipeline import PASSAGES_READ, Verifier
from . import benchmark, metrics
from .tracking import log_run

REPORT_PATH = c.ARTIFACTS_DIR / "evaluation.json"
MAIN: str = "hybrid+rerank"
DEPTH = 20
EVAL_SPLITS = ("test", "challenge", "absolute")


class CachedNLI:
    """Ablation arms mostly read the same passages, so each (premise, claim) pair is scored once."""

    def __init__(self, model: NLIModel) -> None:
        self._model, self._cache = model, {}

    def predict(self, premises, hypothesis):
        missing = [p for p in dict.fromkeys(premises) if (p, hypothesis) not in self._cache]
        for premise, row in zip(missing, self._model.predict(missing, hypothesis), strict=True):
            self._cache[premise, hypothesis] = row
        return np.array([self._cache[p, hypothesis] for p in premises]).reshape(-1, 3)


def _ci(values: list[float]) -> dict:
    array = np.asarray(values, dtype=float)
    low, high = metrics.bootstrap_ci(lambda i: array[i].mean(), len(array))
    return {"value": round(float(array.mean()), 4), "low": round(low, 4), "high": round(high, 4)}


def retrieval_metrics(claims: list[dict], ranked: dict[str, list[str]]) -> dict:
    """Passage-level metrics over claims that cite evidence, plus a document-level hit rate.

    Only the passages the author cited count as relevant. Other passages may hold equally good
    evidence, so passage-level recall is a lower bound on how often usable evidence was found.
    """
    rows = [r for r in claims if r["evidence"]]
    relevant = {r["id"]: {e["passage_id"] for e in r["evidence"]} for r in rows}
    documents = {i: {p.split("#")[0] for p in ids} for i, ids in relevant.items()}
    result = {
        f"recall@{k}": _ci([metrics.recall_at_k(ranked[r["id"]], relevant[r["id"]], k) for r in rows]) for k in (1, 3, 5, 10, 20)
    }
    result["mrr@10"] = _ci([metrics.reciprocal_rank(ranked[r["id"]], relevant[r["id"]]) for r in rows])
    result["document_hit@5"] = _ci(
        [metrics.hit_at_k([p.split("#")[0] for p in ranked[r["id"]]], documents[r["id"]], 5) for r in rows]
    )
    return result | {"claims": len(rows)}


def verdict_metrics(gold: list[str], predicted: list[str]) -> dict:
    g, p = np.array(gold), np.array(predicted)
    matrix = metrics.confusion_matrix(gold, predicted)
    macro = None  # a three-class average means nothing for claims that cover only two classes
    if set(gold) == set(c.LABELS):
        low, high = metrics.bootstrap_ci(lambda i: metrics.macro_f1(g[i], p[i]), len(g))
        macro = {"value": round(metrics.macro_f1(gold, predicted), 4), "low": round(low, 4), "high": round(high, 4)}
    return {
        "accuracy": _ci([float(a == b) for a, b in zip(gold, predicted, strict=True)]),
        "macro_f1": macro,
        "per_class": metrics.per_class(matrix), "confusion": matrix.tolist(), "claims": len(gold),
    }


def calibration_metrics(scores: np.ndarray, gold: list[str], calibration: Calibration) -> dict:
    probabilities = class_probabilities(scores, calibration)
    confidence = probabilities.max(axis=1)
    correct = [c.LABELS[i] == g for i, g in zip(probabilities.argmax(axis=1), gold, strict=True)]
    hits = np.array(correct, dtype=float)
    low, high = metrics.bootstrap_ci(lambda i: metrics.expected_calibration_error(confidence[i], hits[i]), len(gold), samples=1000)
    return {
        "ece": {"value": round(metrics.expected_calibration_error(confidence, correct), 4), "low": round(low, 4), "high": round(high, 4)},
        "brier": round(metrics.brier_score(probabilities, gold), 4),
        "nll": round(negative_log_likelihood(scores, gold, calibration), 4),
        "mean_confidence": round(float(confidence.mean()), 4),
        "bins": metrics.reliability_bins(confidence, correct),
        "temperature": calibration.temperature,
    }


def risk_coverage(confidence: np.ndarray, correct: list[bool]) -> list[dict]:
    """Accuracy when only the most confident share of the claims is answered."""
    order = np.argsort(-confidence, kind="stable")
    hits = np.asarray(correct, dtype=float)[order]
    n = len(hits)
    return [
        {"coverage": share, "accuracy": round(float(hits[: max(1, round(share * n))].mean()), 4)}
        for share in (0.2, 0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1.0)
    ]


def baselines(claims: dict[str, list[dict]]) -> dict[str, dict[str, list[str]]]:
    """Two systems that never read any evidence.

    `claim_only` is a bag-of-words classifier trained on dev claims. If it did well, the wording of
    the claims would give the label away and the benchmark would not measure verification.
    """
    from sklearn.feature_extraction.text import TfidfVectorizer
    from sklearn.linear_model import LogisticRegression
    from sklearn.pipeline import make_pipeline

    dev = claims["dev"]
    model = make_pipeline(TfidfVectorizer(ngram_range=(1, 2), sublinear_tf=True), LogisticRegression(max_iter=1000, alpha=0.1))
    model.fit([r["claim"] for r in dev], [r["label"] for r in dev])
    counts = defaultdict(int)
    for r in dev:
        counts[r["label"]] += 1
    majority = max(counts, key=counts.get)
    return {
        "claim_only": {s: list(model.predict([r["claim"] for r in rows])) for s, rows in claims.items()},
        "majority": {s: [majority] * len(rows) for s, rows in claims.items()},
    }


def _error_type(record: dict, predicted: str, cited: set[str], read: set[str]) -> str:
    """Where the pipeline went wrong: before reading, while reading, or by not abstaining."""
    if record["label"] == c.NEI:
        return "should have abstained"
    if not cited & read:
        return "cited passage not retrieved"
    return "abstained despite evidence" if predicted == c.NEI else "evidence misread"


def evaluate(retriever: HybridRetriever, nli: NLIModel, *, report_path: Path = REPORT_PATH, say=print) -> dict:
    records = benchmark.load()
    claims = {s: [r for r in records if r["split"] == s] for s in benchmark.SPLITS}
    gold = {s: [r["label"] for r in rows] for s, rows in claims.items()}
    cached = CachedNLI(nli)
    unfitted = Calibration(0.5, 1.0)

    ranked: dict[str, dict[str, list[str]]] = {m: {} for m in MODES}
    scores: dict[str, dict[str, np.ndarray]] = {}
    for mode in MODES:
        verifier = Verifier(retriever, cached, unfitted, mode=mode)
        scores[mode] = {}
        for split, rows in claims.items():
            pairs = []
            for r in rows:
                hits = retriever.search(r["claim"], DEPTH, mode)
                ranked[mode][r["id"]] = [h.passage["id"] for h in hits]
                pairs.append(verifier.scores(verifier.read(r["claim"], hits[:PASSAGES_READ])))
            scores[mode][split] = np.array(pairs)
        say(f"scored {mode}")

    fitted = {m: fit(scores[m]["dev"], gold["dev"]) for m in MODES}
    main = fitted[MAIN]

    def predict(mode: str, split: str) -> list[str]:
        return [c.LABELS[i] for i in class_probabilities(scores[mode][split], fitted[mode]).argmax(axis=1)]

    # Upper bound: skip retrieval and hand the model the passage the benchmark cites.
    by_id = {p["id"]: p for p in retriever.passages}
    oracle = {s: _oracle(rows, by_id, retriever, cached, main) for s, rows in claims.items()}

    verdicts: dict[str, dict] = {}
    for split in ("dev", *EVAL_SPLITS):
        verdicts[split] = {m: verdict_metrics(gold[split], predict(m, split)) for m in MODES}
        verdicts[split] |= {name: verdict_metrics(gold[split], p[split]) for name, p in baselines(claims).items()}
        verdicts[split]["cited_passage"] = verdict_metrics(*oracle[split])

    significance = {}
    for split in EVAL_SPLITS:
        right = {m: [float(a == b) for a, b in zip(gold[split], predict(m, split), strict=True)] for m in MODES}
        significance[split] = {
            m: {"difference": round(float(np.mean(right[MAIN]) - np.mean(right[m])), 4),
                "p_value": round(metrics.paired_bootstrap_p(right[MAIN], right[m]), 4)}
            for m in MODES if m != MAIN
        }

    calibration = {}
    for split in ("dev", *EVAL_SPLITS):
        s = scores[MAIN][split]
        after = calibration_metrics(s, gold[split], main)
        probabilities = class_probabilities(s, main)
        correct = [c.LABELS[i] == g for i, g in zip(probabilities.argmax(axis=1), gold[split], strict=True)]
        calibration[split] = {
            "before": calibration_metrics(s, gold[split], Calibration(main.abstain, 1.0)), "after": after,
            "risk_coverage": risk_coverage(probabilities.max(axis=1), correct),
        }

    errors, kinds, predictions = [], {}, {}
    for split in EVAL_SPLITS:
        predicted = predict(MAIN, split)
        probabilities = class_probabilities(scores[MAIN][split], main)
        tally: dict[str, list[int]] = defaultdict(lambda: [0, 0])
        for r, p, prob, (s, f) in zip(claims[split], predicted, probabilities, scores[MAIN][split], strict=True):
            tally[f"{r['label']} / {r['kind']}"][0] += p == r["label"]
            tally[f"{r['label']} / {r['kind']}"][1] += 1
            predictions[r["id"]] = {"predicted": p, "confidence": round(float(prob.max()), 4)}
            if p != r["label"]:
                cited = {e["passage_id"] for e in r["evidence"]}
                errors.append(
                    {"id": r["id"], "split": split, "claim": r["claim"], "gold": r["label"], "predicted": p,
                     "confidence": round(float(prob.max()), 3), "support": round(float(s), 3), "refute": round(float(f), 3),
                     "kind": r["kind"], "type": _error_type(r, p, cited, set(ranked[MAIN][r["id"]][:PASSAGES_READ]))}
                )
        kinds[split] = {k: {"correct": int(a), "total": int(n)} for k, (a, n) in sorted(tally.items())}

    # Latency of the production path, without the cache, one claim at a time.
    verifier = Verifier(retriever, nli, main)
    sample = claims["test"][:: max(1, len(claims["test"]) // 30)][:30]
    verifier.verify(sample[0]["claim"])  # warm-up
    timings = []
    for r in sample:
        start = time.perf_counter()
        verifier.verify(r["claim"])
        timings.append((time.perf_counter() - start) * 1000)

    corpus_sha = json.loads(c.CORPUS_SUMMARY_PATH.read_text())["sha256"]
    benchmark_sha = hashlib.sha256(benchmark.CLAIMS_PATH.read_bytes()).hexdigest()
    params = {
        "corpus_sha256": corpus_sha, "benchmark_sha256": benchmark_sha, "passages_read": PASSAGES_READ,
        "abstain": main.abstain, "temperature": round(main.temperature, 4),
    }
    headline = {
        "test_accuracy": verdicts["test"][MAIN]["accuracy"]["value"], "test_macro_f1": verdicts["test"][MAIN]["macro_f1"]["value"],
        "challenge_accuracy": verdicts["challenge"][MAIN]["accuracy"]["value"],
        "challenge_macro_f1": verdicts["challenge"][MAIN]["macro_f1"]["value"],
        "absolute_accuracy": verdicts["absolute"][MAIN]["accuracy"]["value"],
        "test_ece": calibration["test"]["after"]["ece"]["value"],
    }
    run = log_run("evaluate", params, headline)
    report = {
        "run": run, "benchmark": benchmark.summary(records), "main_system": MAIN, "labels": list(c.LABELS),
        "retrieval": {s: {m: retrieval_metrics(claims[s], ranked[m]) for m in MODES} for s in ("dev", *EVAL_SPLITS)},
        "verdicts": verdicts, "significance": significance,
        "fitted": {m: {"abstain": f.abstain, "temperature": round(f.temperature, 4)} for m, f in fitted.items()},
        "calibration": calibration, "by_kind": kinds, "errors": errors,
        "predictions": predictions,
        "latency_ms": {"claims": len(timings), "p50": round(float(np.percentile(timings, 50))), "p95": round(float(np.percentile(timings, 95)))},
    }
    report_path.parent.mkdir(parents=True, exist_ok=True)
    report_path.write_text(json.dumps(report, indent=1) + "\n")
    main.save(fitted_on="benchmark dev split", claims=len(gold["dev"]), benchmark_sha256=benchmark_sha, corpus_sha256=corpus_sha)
    return report


def _oracle(rows, by_id, retriever, nli, calibration) -> tuple[list[str], list[str]]:

    verifier = Verifier(retriever, nli, calibration, mode="hybrid")  # no relevance weighting
    gold, predicted = [], []
    for r in rows:
        if r["evidence"]:
            hits = [Hit(by_id[e["passage_id"]], 0.0) for e in r["evidence"]]
            gold.append(r["label"])
            predicted.append(decide(*verifier.scores(verifier.read(r["claim"], hits)), calibration)[0])
    return gold, predicted
