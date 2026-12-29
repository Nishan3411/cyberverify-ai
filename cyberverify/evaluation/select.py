"""Model selection on the dev split only: embedding model, NLI model and premise format."""

from __future__ import annotations

import gc
import json
import time

import numpy as np

from .. import config as c
from ..corpus.text import evidence_units, windows
from ..retrieval.hybrid import load_retriever
from ..retrieval.models import EMBEDDERS
from ..verify.aggregate import fit, relevance_weight, class_probabilities
from ..verify.nli import NLI_MODELS, TransformerNLI
from ..verify.pipeline import PASSAGES_READ
from . import benchmark, metrics
from .run import DEPTH, retrieval_metrics
from .tracking import log_run

PATH = c.ARTIFACTS_DIR / "model_selection.json"


def _free() -> None:
    import torch

    gc.collect()
    if torch.backends.mps.is_available():
        torch.mps.empty_cache()


def select(say=print) -> dict:
    dev = benchmark.load("dev")
    gold = [r["label"] for r in dev]
    embedders = {}
    passages = {}
    for key in EMBEDDERS:
        retriever = load_retriever(key)
        for mode in ("dense", "hybrid", "hybrid+rerank"):
            hits = {r["id"]: retriever.search(r["claim"], DEPTH, mode) for r in dev}
            row = retrieval_metrics(dev, {i: [h.passage["id"] for h in found] for i, found in hits.items()})
            embedders[f"{key} / {mode}"] = {k: row[k] for k in ("recall@5", "recall@10", "mrr@10")}
            if key == "bge-small" and mode == "hybrid+rerank":
                passages = {i: found[:PASSAGES_READ] for i, found in hits.items()}
        del retriever
        _free()
        say(f"embedder {key} done")

    rows = []
    for key in NLI_MODELS:
        model = TransformerNLI(key)
        for form in ("sentence", "window", "passage"):
            started, pairs, scores = time.perf_counter(), 0, []
            for r in dev:
                premises, weights = [], []
                for hit in passages[r["id"]]:
                    units = evidence_units(hit.passage["text"])
                    texts = {
                        "sentence": [u.text for u in units], "window": [t for t, _ in windows(units)],
                        "passage": [hit.passage["text"].replace("\n", " ")],
                    }[form]
                    premises += texts
                    weights += [relevance_weight(hit.score)] * len(texts)
                weighted = model.predict(premises, r["claim"])[:, :2] * np.array(weights)[:, None]
                scores.append(weighted.max(axis=0))
                pairs += len(premises)
            seconds = time.perf_counter() - started
            matrix = np.array(scores)
            calibration = fit(matrix, gold)
            predicted = [c.LABELS[i] for i in class_probabilities(matrix, calibration).argmax(axis=1)]
            rows.append(
                {"nli": key, "premise": form, "macro_f1": round(metrics.macro_f1(gold, predicted), 4),
                 "accuracy": round(metrics.accuracy(gold, predicted), 4), "pairs": pairs, "seconds": round(seconds, 1)}
            )
            say(f"{key} / {form}: macro-F1 {rows[-1]['macro_f1']}")
        del model
        _free()
    rows.sort(key=lambda r: -r["macro_f1"])
    best = rows[0]
    run = log_run("select", {"split": "dev", "claims": len(dev)}, {"best": f"{best['nli']} / {best['premise']}", "macro_f1": best["macro_f1"]})
    result = {"run": run["id"], "split": "dev", "claims": len(dev), "embedders": embedders, "nli": rows}
    PATH.parent.mkdir(parents=True, exist_ok=True)
    PATH.write_text(json.dumps(result, indent=1) + "\n")
    return result
