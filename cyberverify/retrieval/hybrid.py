"""Hybrid retrieval: BM25 and dense search fused by rank, then reranked by a cross-encoder."""

from __future__ import annotations

import json
from collections.abc import Sequence
from dataclasses import dataclass
from pathlib import Path
from typing import Literal, Protocol

from .. import config as c
from .bm25 import BM25Index
from .vector_index import FlatIndex, VectorIndex

Mode = Literal["bm25", "dense", "hybrid", "hybrid+rerank"]
MODES: tuple[Mode, ...] = ("bm25", "dense", "hybrid", "hybrid+rerank")
RRF_K = 60
POOL = 50  # candidates taken from each retriever before fusion
RERANK_POOL = 30  # fused candidates the cross-encoder reads


class QueryEncoder(Protocol):
    def query(self, text: str): ...


class PairScorer(Protocol):
    def score(self, query: str, texts: Sequence[str]) -> list[float]: ...


@dataclass
class Hit:
    passage: dict
    score: float  # score of the last stage that ran; only comparable within one query and mode
    bm25_rank: int | None = None
    dense_rank: int | None = None


def searchable(passage: dict) -> str:
    """Indexed text: title and heading path give a short passage its context."""
    return f"{passage['title']}. {passage['section']}. {passage['text']}"


def reciprocal_rank_fusion(rankings: Sequence[Sequence[int]], k: int = RRF_K) -> list[tuple[int, float]]:
    """Score each document by the sum of 1 / (k + rank).

    Ranks are used because BM25 scores and cosine similarities have no common scale.
    """
    scores: dict[int, float] = {}
    for ranking in rankings:
        for rank, doc in enumerate(ranking, start=1):
            scores[doc] = scores.get(doc, 0.0) + 1.0 / (k + rank)
    return sorted(scores.items(), key=lambda item: (-item[1], item[0]))


class HybridRetriever:
    def __init__(
        self, passages: list[dict], bm25: BM25Index, vectors: VectorIndex, encoder: QueryEncoder, reranker: PairScorer
    ) -> None:
        if not len(passages) == bm25.size == vectors.size:
            raise ValueError("corpus and indexes have different sizes; run `python -m cyberverify index`")
        self.passages, self.bm25, self.vectors = passages, bm25, vectors
        self.encoder, self.reranker = encoder, reranker

    def search(self, query: str, k: int = 10, mode: Mode = "hybrid+rerank") -> list[Hit]:
        lexical = [i for i, _ in self.bm25.search(query, POOL)] if mode != "dense" else []
        dense = [i for i, _ in self.vectors.search(self.encoder.query(query), POOL)] if mode != "bm25" else []
        fused = reciprocal_rank_fusion([r for r in (lexical, dense) if r])
        if mode == "hybrid+rerank":
            pool = [i for i, _ in fused[:RERANK_POOL]]
            scores = self.reranker.score(query, [searchable(self.passages[i]) for i in pool])
            fused = sorted(zip(pool, scores, strict=True), key=lambda item: -item[1])
        lexical_rank = {doc: r for r, doc in enumerate(lexical, 1)}
        dense_rank = {doc: r for r, doc in enumerate(dense, 1)}
        return [Hit(self.passages[i], s, lexical_rank.get(i), dense_rank.get(i)) for i, s in fused[:k]]


def build_vectors(
    passages: list[dict], encoder_key: str = "bge-small", index_dir: Path = c.INDEX_DIR, *, corpus_sha: str = ""
) -> None:
    """Embed the corpus and store the matrix with the hash of the corpus it belongs to."""
    from .models import Embedder

    vectors = Embedder(encoder_key).documents([searchable(p) for p in passages], progress=True)
    FlatIndex(vectors).save(index_dir / f"{encoder_key}.npy")
    meta = {"corpus_sha256": corpus_sha, "passages": len(passages), "model": encoder_key}
    (index_dir / f"{encoder_key}.json").write_text(json.dumps(meta))


def load_retriever(encoder_key: str = "bge-small", index_dir: Path = c.INDEX_DIR) -> HybridRetriever:
    from ..corpus.build import load_corpus
    from .models import Embedder, Reranker

    passages = load_corpus()
    corpus_sha = json.loads(c.CORPUS_SUMMARY_PATH.read_text())["sha256"]
    meta_path = index_dir / f"{encoder_key}.json"
    if not meta_path.exists() or json.loads(meta_path.read_text())["corpus_sha256"] != corpus_sha:
        raise RuntimeError("the vector index is missing or stale; run `python -m cyberverify index`")
    vectors = FlatIndex.load(index_dir / f"{encoder_key}.npy")
    return HybridRetriever(
        passages, BM25Index([searchable(p) for p in passages]), vectors, Embedder(encoder_key), Reranker()
    )
