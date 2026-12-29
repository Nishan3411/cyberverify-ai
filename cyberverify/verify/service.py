"""Loads the full pipeline from disk."""

from __future__ import annotations

import json

from .. import config as c
from ..retrieval.hybrid import load_retriever
from .aggregate import Calibration
from .nli import NLI_MODELS, TransformerNLI
from .pipeline import Verifier

ENCODER = "bge-small"
NLI = "deberta-large-fever"


def load_verifier() -> Verifier:
    return Verifier(load_retriever(ENCODER), TransformerNLI(NLI), Calibration.load())


def model_card() -> dict:
    """What produced a verdict, so a result can be reproduced later."""
    from ..retrieval.models import EMBEDDERS, RERANKER

    corpus = json.loads(c.CORPUS_SUMMARY_PATH.read_text())
    calibration = Calibration.load()
    return {
        "embedder": f"{EMBEDDERS[ENCODER].name}@{EMBEDDERS[ENCODER].revision[:8]}",
        "reranker": f"{RERANKER.name}@{RERANKER.revision[:8]}",
        "nli": f"{NLI_MODELS[NLI].name}@{NLI_MODELS[NLI].revision[:8]}",
        "abstain_threshold": calibration.abstain,
        "temperature": round(calibration.temperature, 3),
        "corpus_sha256": corpus["sha256"],
        "passages": corpus["passages"],
    }
