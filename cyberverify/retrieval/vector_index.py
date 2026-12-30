"""Vector search behind a small interface.

`FlatIndex` is exact search: one matrix product over the whole corpus. For about 10,000
passages of 384 dimensions that is 15 MB, so an approximate index would add tuning and recall
loss for no gain. A Qdrant or FAISS adapter only has to implement `VectorIndex`; none is
shipped because none has been tested here.
"""

from __future__ import annotations

from pathlib import Path
from typing import Protocol

import numpy as np


class VectorIndex(Protocol):
    size: int

    def search(self, vector: np.ndarray, k: int) -> list[tuple[int, float]]: ...


class FlatIndex:
    def __init__(self, vectors: np.ndarray) -> None:
        if vectors.ndim != 2 or not len(vectors):
            raise ValueError("expected a non-empty (n, dim) matrix")
        norms = np.linalg.norm(vectors, axis=1, keepdims=True)
        self._vectors = (vectors / np.maximum(norms, 1e-12)).astype(np.float32)
        self.size, self.dim = self._vectors.shape

    def search(self, vector: np.ndarray, k: int) -> list[tuple[int, float]]:
        """Top-k `(document index, cosine similarity)` pairs."""
        vector = np.asarray(vector, dtype=np.float32).ravel()
        if vector.shape[0] != self.dim:
            raise ValueError(f"query has {vector.shape[0]} dimensions, index has {self.dim}")
        scores = self._vectors @ (vector / max(float(np.linalg.norm(vector)), 1e-12))
        k = min(k, self.size)
        top = np.argpartition(-scores, k - 1)[:k]
        top = top[np.lexsort((top, -scores[top]))]
        return [(int(i), float(scores[i])) for i in top]

    @property
    def matrix(self) -> np.ndarray:
        """All vectors, one unit-length row for each passage."""
        return self._vectors

    def save(self, path: Path) -> None:
        path.parent.mkdir(parents=True, exist_ok=True)
        np.save(path, self._vectors)

    @classmethod
    def load(cls, path: Path) -> FlatIndex:
        return cls(np.load(path, allow_pickle=False))
