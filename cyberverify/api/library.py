"""The knowledge base as documents instead of loose passages: a catalogue, a reader, a graph and a comparison.

Two kinds of links exist, and both can be traced. "mentions" means that the text of one document names a
CWE entry. "similar" means that the average embeddings of two documents are close, nothing more.
"""

from __future__ import annotations

import re
from collections import defaultdict
from functools import cached_property

import numpy as np

from ..retrieval.hybrid import HybridRetriever
from .shelves import shelf

NEIGHBOURS = 6
PAIRS = 12
MIN_PAIR = 0.6  # cosine below this is mostly shared vocabulary
_CWE = re.compile(r"\bCWE-(\d{1,5})\b")


class Library:
    def __init__(self, retriever: HybridRetriever) -> None:
        self.passages = retriever.passages
        self._vectors = retriever.vectors.matrix
        self.rows: dict[str, list[int]] = defaultdict(list)
        for i, p in enumerate(self.passages):
            self.rows[p["doc_id"]].append(i)
        self.ids = list(self.rows)
        self._at = {doc: n for n, doc in enumerate(self.ids)}

    def _card(self, doc: str) -> dict:
        rows = self.rows[doc]
        first = self.passages[rows[0]]
        return {"id": doc, "source": first["source"], "title": first["title"], "topic": shelf(first["title"], first["topic"]), "passages": len(rows)}

    @cached_property
    def catalogue(self) -> list[dict]:
        return [self._card(doc) for doc in self.ids]

    @cached_property
    def _means(self) -> np.ndarray:
        means = np.array([self._vectors[rows].mean(axis=0) for rows in self.rows.values()])
        return means / np.maximum(np.linalg.norm(means, axis=1, keepdims=True), 1e-12)

    @cached_property
    def _mentions(self) -> dict[str, list[str]]:
        found = {doc: dict.fromkeys(f"cwe:{n}" for i in rows for n in _CWE.findall(self.passages[i]["text"])) for doc, rows in self.rows.items()}
        return {doc: [t for t in targets if t in self.rows and t != doc] for doc, targets in found.items()}

    def _similar(self, doc: str, k: int = NEIGHBOURS) -> list[tuple[str, float]]:
        scores = self._means @ self._means[self._at[doc]]
        order = np.lexsort((np.arange(len(scores)), -scores))
        return [(self.ids[i], round(float(scores[i]), 3)) for i in order if self.ids[i] != doc][:k]

    @cached_property
    def graph(self) -> dict:
        """Every document with its three closest ones, and every mention of a CWE entry. Pairs are listed once."""
        links: dict[tuple[int, int], dict] = {}
        for doc in self.ids:
            for other, score in self._similar(doc, 3):
                a, b = sorted((self._at[doc], self._at[other]))
                links.setdefault((a, b), {"a": a, "b": b, "similar": score})
            for other in self._mentions[doc]:
                a, b = sorted((self._at[doc], self._at[other]))
                links.setdefault((a, b), {"a": a, "b": b})["mentions"] = True
        return {"documents": self.catalogue, "links": list(links.values())}

    def document(self, doc: str) -> dict | None:
        if doc not in self.rows:
            return None
        rows = self.rows[doc]
        first = self.passages[rows[0]]
        return self._card(doc) | {
            "url": first["url"].split("#")[0], "version": first["version"], "license": first["license"],
            "text": [{k: self.passages[i][k] for k in ("id", "section", "text", "url")} for i in rows],
            "similar": [self._card(d) | {"score": s} for d, s in self._similar(doc)],
            "mentions": [self._card(d) for d in self._mentions[doc]],
            "mentioned_by": [self._card(d) for d in self.ids if doc in self._mentions[d]],
        }

    def compare(self, left: str, right: str) -> dict | None:
        """Passages of two documents that are closest in meaning, each used once, best pair first."""
        if left not in self.rows or right not in self.rows or left == right:
            return None
        a, b = self.rows[left], self.rows[right]
        scores = self._vectors[a] @ self._vectors[b].T
        pairs, best = [], scores.copy()
        while len(pairs) < min(PAIRS, len(a), len(b)):
            i, j = np.unravel_index(int(best.argmax()), best.shape)
            if best[i, j] < MIN_PAIR:
                break
            pairs.append({"left": self.passages[a[i]]["id"], "right": self.passages[b[j]]["id"], "score": round(float(best[i, j]), 3)})
            best[i, :], best[:, j] = -2, -2
        return {"left": self.document(left), "right": self.document(right), "pairs": pairs, "overall": round(float(self._means[self._at[left]] @ self._means[self._at[right]]), 3)}
