"""BM25 (Okapi) with precomputed postings.

Every per-term, per-document weight is computed once at build time, so a query only adds up
a few arrays. `tests/test_retrieval.py` checks the scores against the `rank-bm25` package.
"""

from __future__ import annotations

import math
from collections import Counter
from collections.abc import Callable, Sequence

import numpy as np

from .tokenizer import tokenize


class BM25Index:
    def __init__(
        self, texts: Sequence[str], *, k1: float = 1.2, b: float = 0.75, tokenizer: Callable[[str], list[str]] = tokenize
    ) -> None:
        if not texts:
            raise ValueError("cannot index an empty corpus")
        if k1 < 0 or not 0 <= b <= 1:
            raise ValueError("BM25 needs k1 >= 0 and 0 <= b <= 1")
        self.tokenizer = tokenizer
        self.size = len(texts)
        counts = [Counter(tokenizer(t)) for t in texts]
        lengths = np.array([sum(c.values()) for c in counts], dtype=np.float32)
        norm = k1 * (1 - b + b * lengths / max(float(lengths.mean()), 1.0))

        postings: dict[str, tuple[list[int], list[int]]] = {}
        for doc, count in enumerate(counts):
            for term, tf in count.items():
                docs, tfs = postings.setdefault(term, ([], []))
                docs.append(doc)
                tfs.append(tf)
        self._postings: dict[str, tuple[np.ndarray, np.ndarray]] = {}
        for term, (docs, tfs) in postings.items():
            # The "+1" keeps idf positive for terms that occur in more than half the corpus.
            idf = math.log(1 + (self.size - len(docs) + 0.5) / (len(docs) + 0.5))
            index = np.array(docs, dtype=np.int32)
            tf = np.array(tfs, dtype=np.float32)
            self._postings[term] = (index, idf * tf * (k1 + 1) / (tf + norm[index]))

    def scores(self, query: str) -> np.ndarray:
        result = np.zeros(self.size, dtype=np.float32)
        for term, weight in Counter(self.tokenizer(query)).items():
            if posting := self._postings.get(term):
                result[posting[0]] += weight * posting[1]
        return result

    def frequency(self, term: str) -> int:
        """In how many documents a term of the index occurs."""
        posting = self._postings.get(term)
        return 0 if posting is None else len(posting[0])

    def search(self, query: str, k: int) -> list[tuple[int, float]]:
        """Top-k `(document index, score)` pairs with a positive score, ties broken by index."""
        scores = self.scores(query)
        top = np.lexsort((np.arange(self.size), -scores))[:k]
        return [(int(i), float(scores[i])) for i in top if scores[i] > 0]
