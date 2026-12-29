"""Pinned transformer models. Each wrapper loads once and is shared by the whole process."""

from __future__ import annotations

import os
import threading
from collections.abc import Sequence

import numpy as np

from ..config import ModelSpec

EMBEDDERS = {
    "bge-small": ModelSpec("BAAI/bge-small-en-v1.5", "5c38ec7c405ec4b44b94cc5a9bb96e735b38267a", "MIT"),
    "minilm": ModelSpec("sentence-transformers/all-MiniLM-L6-v2", "1110a243fdf4706b3f48f1d95db1a4f5529b4d41", "Apache-2.0"),
}
QUERY_PREFIX = {"bge-small": "Represent this sentence for searching relevant passages: "}
RERANKER = ModelSpec("cross-encoder/ms-marco-MiniLM-L6-v2", "233902d25c440f23af6f7d6e94d2946bac0bee0a", "Apache-2.0")
WEIGHTS = ["*.json", "*.txt", "*.model", "model.safetensors", "1_Pooling/*"]

# One model runs at a time: concurrent requests take turns instead of multiplying memory use.
MODEL_LOCK = threading.Lock()


def device() -> str:
    """`CYBERVERIFY_DEVICE` if set, else Apple GPU, CUDA or CPU."""
    import torch

    if chosen := os.environ.get("CYBERVERIFY_DEVICE"):
        return chosen
    if torch.backends.mps.is_available():
        return "mps"
    return "cuda" if torch.cuda.is_available() else "cpu"


def local_path(spec: ModelSpec) -> str:
    """Resolve a model from the local cache, downloading the pinned revision on first use.

    Only safetensors weights are fetched, so loading a model never unpickles remote data.
    """
    from huggingface_hub import snapshot_download

    try:
        return snapshot_download(spec.name, revision=spec.revision, allow_patterns=WEIGHTS, local_files_only=True)
    except Exception:
        return snapshot_download(spec.name, revision=spec.revision, allow_patterns=WEIGHTS)


class Embedder:
    def __init__(self, key: str = "bge-small") -> None:
        from sentence_transformers import SentenceTransformer

        self.key, self.spec = key, EMBEDDERS[key]
        self._model = SentenceTransformer(local_path(self.spec), device=device())
        self._model.max_seq_length = 384

    def documents(self, texts: Sequence[str], *, progress: bool = False) -> np.ndarray:
        with MODEL_LOCK:
            return self._model.encode(list(texts), batch_size=32, normalize_embeddings=True, show_progress_bar=progress)

    def query(self, text: str) -> np.ndarray:
        with MODEL_LOCK:
            return self._model.encode(QUERY_PREFIX.get(self.key, "") + text, normalize_embeddings=True, show_progress_bar=False)


class Reranker:
    """Cross-encoder that reads claim and passage together. Scores are logits: higher is more relevant."""

    def __init__(self) -> None:
        from sentence_transformers import CrossEncoder

        self._model = CrossEncoder(local_path(RERANKER), device=device(), max_length=384)

    def score(self, query: str, texts: Sequence[str]) -> list[float]:
        if not texts:
            return []
        import torch

        with MODEL_LOCK:
            scores = self._model.predict(
                [(query, t) for t in texts], batch_size=16, activation_fn=torch.nn.Identity(), show_progress_bar=False
            )
        return [float(s) for s in scores]
