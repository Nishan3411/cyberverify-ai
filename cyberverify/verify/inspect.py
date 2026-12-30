"""How a verdict came about: every candidate of both searches, and the verdict each search mode leads to.

It runs the same steps as `Verifier.verify` and keeps what that throws away. The final mode therefore
always gives the verdict that `verify` gives.
"""

from __future__ import annotations

import time
from collections import Counter
from collections.abc import Mapping

import numpy as np

from ..retrieval.hybrid import MODES, POOL, RERANK_POOL, Hit, reciprocal_rank_fusion, searchable
from .aggregate import Calibration, decide, relevance_weight, stance_scores
from .pipeline import PASSAGES_READ, Verifier, validate_claim


def inspect(verifier: Verifier, text: str, calibrations: Mapping[str, Calibration] | None = None) -> dict:
    """`calibrations` holds the threshold fitted for each mode. A mode without one uses the verifier's own."""
    claim, r = validate_claim(text), verifier.retriever
    started = time.perf_counter()
    lexical, dense = r.bm25.search(claim, POOL), r.vectors.search(r.encoder.query(claim), POOL)
    lexical_rank = {doc: (rank, score) for rank, (doc, score) in enumerate(lexical, 1)}
    dense_rank = {doc: (rank, score) for rank, (doc, score) in enumerate(dense, 1)}
    fused = [doc for doc, _ in reciprocal_rank_fusion([x for x in ([d for d, _ in lexical], [d for d, _ in dense]) if x])]
    pool = fused[:RERANK_POOL]
    scores = dict(zip(pool, r.reranker.score(claim, [searchable(r.passages[i]) for i in pool]), strict=True))
    reranked = sorted(pool, key=lambda i: -scores[i])
    order = {"bm25": list(lexical_rank), "dense": list(dense_rank), "hybrid": fused, "hybrid+rerank": reranked}

    # Passages are read once, although several modes may choose the same one.
    chosen = list(dict.fromkeys(i for mode in MODES for i in order[mode][:PASSAGES_READ]))
    read = {item.hit.passage["id"]: item.probabilities for item in verifier.read(claim, [Hit(r.passages[i], 0.0) for i in chosen])}
    modes = {}
    for mode in MODES:
        top = order[mode][:PASSAGES_READ]
        weights = [scores[i] if mode == "hybrid+rerank" else None for i in top]
        rows = np.array([read[r.passages[i]["id"]] for i in top])
        support, refute = stance_scores(rows, weights) if top else (0.0, 0.0)
        calibration = verifier.calibration if mode == verifier.mode else (calibrations or {}).get(mode, verifier.calibration)
        verdict, probabilities = decide(support, refute, calibration)
        modes[mode] = {
            "verdict": verdict, "confidence": round(probabilities[verdict], 4),
            "probabilities": {k: round(v, 4) for k, v in probabilities.items()},
            "support": round(support, 4), "refute": round(refute, 4), "abstain": calibration.abstain,
            "passages": [r.passages[i]["id"] for i in top],
        }

    position = {name: {doc: rank for rank, doc in enumerate(ranking, 1)} for name, ranking in (("fused", fused), ("reranked", reranked))}
    candidates = []
    for doc in fused:
        p, entails = r.passages[doc], read.get(r.passages[doc]["id"])
        candidates.append({
            "passage_id": p["id"], "doc_id": p["doc_id"], "source": p["source"], "title": p["title"], "section": p["section"],
            "bm25": _ranked(lexical_rank.get(doc), 2), "dense": _ranked(dense_rank.get(doc), 3), "fused_rank": position["fused"][doc],
            "rerank_rank": position["reranked"].get(doc), "relevance": round(relevance_weight(scores[doc]), 4) if doc in scores else None,
            "read": None if entails is None else {
                "entails": round(float(entails[0]), 4), "contradicts": round(float(entails[1]), 4), "neutral": round(float(entails[2]), 4)},
        })
    return {
        "claim": claim,
        "words": [{"word": w, "passages": r.bm25.frequency(w)} for w in Counter(r.bm25.tokenizer(claim))],
        "counts": {
            "searched": len(r.passages), "bm25": len(lexical), "dense": len(dense), "both": len(lexical_rank.keys() & dense_rank.keys()),
            "fused": len(fused), "reranked": len(pool), "read": min(PASSAGES_READ, len(reranked)),
        },
        "modes": modes, "main_mode": verifier.mode, "candidates": candidates, "total_ms": round((time.perf_counter() - started) * 1000),
    }


def _ranked(entry: tuple[int, float] | None, digits: int) -> dict | None:
    return None if entry is None else {"rank": entry[0], "score": round(entry[1], digits)}
