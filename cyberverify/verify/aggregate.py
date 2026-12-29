"""From scored evidence to one calibrated verdict.

For every retrieved passage the NLI model gives P(entail) and P(contradict), and the reranker
gives a relevance logit. A passage can only count as far as it is relevant:

    support = max over passages of  sigmoid(relevance) * P(entail)
    refute  = max over passages of  sigmoid(relevance) * P(contradict)

The third score is a constant, `abstain`: the evidence strength a claim needs before the system
commits. The three scores become probabilities through a temperature-scaled softmax over their
logarithms. The temperature never changes which verdict wins, only how confident it is, so the
abstain threshold decides verdicts and the temperature only calibrates them. Both are fitted on
the dev split.

The maximum is used instead of a mean or a vote because one explicit passage settles a claim,
while most retrieved passages are merely on topic.
"""

from __future__ import annotations

import json
import math
from collections.abc import Sequence
from dataclasses import asdict, dataclass
from pathlib import Path

import numpy as np

from ..config import CALIBRATION_PATH, LABELS

FLOOR = 1e-4  # keeps log() finite and caps how certain any verdict can look


@dataclass(frozen=True)
class Calibration:
    abstain: float
    temperature: float

    def save(self, path: Path = CALIBRATION_PATH, **context) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        path.write_text(json.dumps(asdict(self) | context, indent=2) + "\n")

    @classmethod
    def load(cls, path: Path = CALIBRATION_PATH) -> Calibration:
        data = json.loads(path.read_text())
        return cls(abstain=float(data["abstain"]), temperature=float(data["temperature"]))


def relevance_weight(logit: float | None) -> float:
    """Reranker logit to a weight in (0, 1). Without a reranker every passage counts fully."""
    if logit is None:
        return 1.0
    return 1.0 / (1.0 + math.exp(-max(-60.0, min(60.0, logit))))


def stance_scores(probabilities: np.ndarray, relevance: Sequence[float | None]) -> tuple[float, float]:
    """`(support, refute)` for one claim. `probabilities` has the NLI columns entail, contradict, neutral."""
    if not len(probabilities):
        return 0.0, 0.0
    weighted = probabilities[:, :2] * np.array([relevance_weight(r) for r in relevance])[:, None]
    return float(weighted[:, 0].max()), float(weighted[:, 1].max())


def class_probabilities(scores: np.ndarray, calibration: Calibration) -> np.ndarray:
    """(n, 2) support and refute scores to (n, 3) probabilities in the order of `LABELS`."""
    scores = np.atleast_2d(np.asarray(scores, dtype=float))
    full = np.column_stack([scores, np.full(len(scores), calibration.abstain)])
    logits = np.log(np.clip(full, FLOOR, 1.0)) / calibration.temperature
    exp = np.exp(logits - logits.max(axis=1, keepdims=True))
    return exp / exp.sum(axis=1, keepdims=True)


def decide(support: float, refute: float, calibration: Calibration) -> tuple[str, dict[str, float]]:
    probabilities = class_probabilities(np.array([[support, refute]]), calibration)[0]
    return LABELS[int(probabilities.argmax())], {label: float(p) for label, p in zip(LABELS, probabilities, strict=True)}


def negative_log_likelihood(scores: np.ndarray, gold: Sequence[str], calibration: Calibration) -> float:
    probabilities = class_probabilities(scores, calibration)
    index = [LABELS.index(g) for g in gold]
    return float(-np.log(np.clip(probabilities[np.arange(len(gold)), index], 1e-9, 1)).mean())


def fit(scores: np.ndarray, gold: Sequence[str]) -> Calibration:
    """Fit both parameters by grid search on negative log-likelihood.

    With two parameters and under a hundred claims a grid is fast, exact enough and has no
    optimiser settings to explain.
    """
    candidates = (
        Calibration(float(a), float(t)) for a in np.arange(0.02, 0.92, 0.02) for t in np.geomspace(0.2, 5.0, 40)
    )
    return min(candidates, key=lambda cal: negative_log_likelihood(scores, gold, cal))
