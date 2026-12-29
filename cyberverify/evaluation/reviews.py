"""Human review of the AI-written labels: agreement statistics and export.

Reviews are entered on the Review page (blind: the proposed label stays hidden until the reviewer
has answered) and live in the state database. Exporting writes them next to the benchmark, so they
can be committed. They never overwrite the AI label; both stay visible.
"""

from __future__ import annotations

import json
from pathlib import Path

import numpy as np

from .. import config as c
from . import benchmark, metrics

PATH = c.BENCHMARK_DIR / "human_reviews.jsonl"


def _sha(text: str) -> str:
    import hashlib

    return hashlib.sha256(text.encode()).hexdigest()


def current(reviews: list[dict], records: list[dict]) -> list[tuple[dict, dict]]:
    """Pairs of (review, claim). A review of an older wording of a claim no longer counts."""
    claims = {r["id"]: r for r in records}
    return [
        (review, claims[review["claim_id"]])
        for review in reviews
        if review["claim_id"] in claims and _sha(claims[review["claim_id"]]["claim"]) == review["claim_sha256"]
    ]


def agreement(reviews: list[dict], records: list[dict], predictions: dict[str, dict]) -> dict:
    """How far one or more people agree with the AI labels, and how the system scores against them."""
    pairs = current(reviews, records)
    result = {"reviewed": len({r["claim_id"] for r, _ in pairs}), "total": len(records), "kappa": None, "agreement": None, "system": None}
    if not pairs:
        return result
    human, proposed = [r["label"] for r, _ in pairs], [claim["label"] for _, claim in pairs]
    result["agreement"] = round(metrics.accuracy(human, proposed), 4)
    result["kappa"] = round(metrics.cohens_kappa(human, proposed), 4)
    # Dev claims are left out here because the thresholds were fitted on them.
    held_out = [(r["label"], predictions[claim["id"]]["predicted"]) for r, claim in pairs if claim["id"] in predictions and claim["split"] != "dev"]
    if held_out:
        hits = np.array([float(h == p) for h, p in held_out])
        low, high = metrics.bootstrap_ci(lambda i: hits[i].mean(), len(hits))
        result["system"] = {"claims": len(hits), "accuracy": round(float(hits.mean()), 4), "low": round(low, 4), "high": round(high, 4)}
    return result


def export(path: Path = PATH) -> int:
    from ..api.settings import Settings
    from ..api.store import Store

    rows = [r for r, _ in current(Store(Settings().state_dir).reviews(), benchmark.load())]
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in rows), "utf-8")
    return len(rows)
