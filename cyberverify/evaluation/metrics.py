"""Retrieval, classification and calibration metrics, with bootstrap confidence intervals."""

from __future__ import annotations

from collections.abc import Callable, Sequence

import numpy as np

from ..config import LABELS


# --- Retrieval (binary relevance) ----------------------------------------------


def recall_at_k(retrieved: Sequence[str], relevant: set[str], k: int) -> float:
    if not relevant:
        raise ValueError("recall is undefined without relevant items")
    return len(set(retrieved[:k]) & relevant) / len(relevant)


def hit_at_k(retrieved: Sequence[str], relevant: set[str], k: int) -> float:
    if not relevant:
        raise ValueError("hit rate is undefined without relevant items")
    return float(any(item in relevant for item in retrieved[:k]))


def reciprocal_rank(retrieved: Sequence[str], relevant: set[str], k: int = 10) -> float:
    for rank, item in enumerate(retrieved[:k], start=1):
        if item in relevant:
            return 1.0 / rank
    return 0.0


# --- Classification -------------------------------------------------------------


def confusion_matrix(gold: Sequence[str], predicted: Sequence[str], labels: Sequence[str] = LABELS) -> np.ndarray:
    """Rows are gold labels, columns are predictions."""
    index = {label: i for i, label in enumerate(labels)}
    matrix = np.zeros((len(labels), len(labels)), dtype=int)
    for g, p in zip(gold, predicted, strict=True):
        matrix[index[g], index[p]] += 1
    return matrix


def per_class(matrix: np.ndarray, labels: Sequence[str] = LABELS) -> dict[str, dict[str, float]]:
    """Precision, recall and F1 per label. A label that is never predicted has precision 0."""
    result = {}
    for i, label in enumerate(labels):
        true_positive = matrix[i, i]
        predicted, actual = matrix[:, i].sum(), matrix[i].sum()
        precision = true_positive / predicted if predicted else 0.0
        recall = true_positive / actual if actual else 0.0
        f1 = 2 * precision * recall / (precision + recall) if precision + recall else 0.0
        result[label] = {"precision": float(precision), "recall": float(recall), "f1": float(f1), "support": int(actual)}
    return result


def accuracy(gold: Sequence[str], predicted: Sequence[str]) -> float:
    return float(np.mean([g == p for g, p in zip(gold, predicted, strict=True)]))


def macro_f1(gold: Sequence[str], predicted: Sequence[str], labels: Sequence[str] = LABELS) -> float:
    return float(np.mean([row["f1"] for row in per_class(confusion_matrix(gold, predicted, labels), labels).values()]))


def cohens_kappa(a: Sequence[str], b: Sequence[str]) -> float:
    """Agreement between two annotators, corrected for chance."""
    if not a:
        raise ValueError("kappa needs at least one pair of labels")
    labels = sorted(set(a) | set(b))
    matrix = confusion_matrix(a, b, labels)
    n = matrix.sum()
    observed = np.trace(matrix) / n
    expected = float((matrix.sum(axis=0) * matrix.sum(axis=1)).sum()) / n**2
    return 1.0 if expected == 1 else float((observed - expected) / (1 - expected))


# --- Calibration ----------------------------------------------------------------


def reliability_bins(confidence: Sequence[float], correct: Sequence[bool], bins: int = 10) -> list[dict]:
    """Equal-width bins over (0, 1] with mean confidence and accuracy. Empty bins are omitted."""
    conf, hit = np.asarray(confidence, dtype=float), np.asarray(correct, dtype=float)
    which = np.clip(np.ceil(conf * bins).astype(int) - 1, 0, bins - 1)
    return [
        {
            "lower": i / bins, "upper": (i + 1) / bins, "count": int(mask.sum()),
            "confidence": float(conf[mask].mean()), "accuracy": float(hit[mask].mean()),
        }
        for i in range(bins)
        if (mask := which == i).any()
    ]


def expected_calibration_error(confidence: Sequence[float], correct: Sequence[bool], bins: int = 10) -> float:
    """Average gap between confidence and accuracy, weighted by bin size."""
    n = len(confidence)
    return sum(b["count"] / n * abs(b["confidence"] - b["accuracy"]) for b in reliability_bins(confidence, correct, bins))


def brier_score(probabilities: np.ndarray, gold: Sequence[str], labels: Sequence[str] = LABELS) -> float:
    """Multi-class Brier score: 0 is perfect, 2 is confidently wrong every time."""
    target = np.array([[float(g == label) for label in labels] for g in gold])
    return float(((np.asarray(probabilities) - target) ** 2).sum(axis=1).mean())


# --- Uncertainty ----------------------------------------------------------------


def bootstrap_ci(
    statistic: Callable[[np.ndarray], float], n: int, *, samples: int = 2000, level: float = 0.95, seed: int = 13
) -> tuple[float, float]:
    """Percentile bootstrap interval. `statistic` receives an array of resampled row indices."""
    rng = np.random.default_rng(seed)
    values = [statistic(rng.integers(0, n, n)) for _ in range(samples)]
    tail = (1 - level) / 2
    low, high = np.quantile(values, [tail, 1 - tail])
    return float(low), float(high)


def paired_bootstrap_p(a: Sequence[float], b: Sequence[float], *, samples: int = 5000, seed: int = 13) -> float:
    """Two-sided p-value for a difference in means between two systems scored on the same claims."""
    diff = np.asarray(a, dtype=float) - np.asarray(b, dtype=float)
    observed = abs(diff.mean())
    if observed == 0:
        return 1.0
    rng = np.random.default_rng(seed)
    centred = diff - diff.mean()
    means = centred[rng.integers(0, len(diff), (samples, len(diff)))].mean(axis=1)
    return float((np.sum(np.abs(means) >= observed) + 1) / (samples + 1))
