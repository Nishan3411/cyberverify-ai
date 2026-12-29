import numpy as np
import pytest
from rank_bm25 import BM25Okapi

from cyberverify.retrieval.bm25 import BM25Index
from cyberverify.retrieval.hybrid import MODES, HybridRetriever, reciprocal_rank_fusion
from cyberverify.retrieval.tokenizer import tokenize
from cyberverify.retrieval.vector_index import FlatIndex


def test_tokenizer_keeps_technical_tokens_and_negation():
    assert tokenize("The user's SHA-256 in TLS 1.3") == ["user", "sha-256", "sha", "256", "tls", "1.3"]
    assert tokenize("cross-site") == ["cross-site", "cross", "site"]
    assert tokenize("Never store passwords") == ["never", "store", "password"]
    assert tokenize("policies classes status") == ["policy", "class", "status"]


def test_bm25_matches_the_reference_package():
    """Same ranking weights as rank-bm25 once its different idf formula is taken out."""
    rng = np.random.default_rng(0)
    vocabulary = [f"w{i}" for i in range(40)]
    docs = [" ".join(rng.choice(vocabulary, rng.integers(5, 30))) for _ in range(60)]
    ours, reference = BM25Index(docs, tokenizer=str.split), BM25Okapi([d.split() for d in docs], k1=1.2, b=0.75)
    for term in vocabulary[:15]:
        df = sum(term in d.split() for d in docs)
        idf = np.log(1 + (len(docs) - df + 0.5) / (df + 0.5))
        expected = np.array(reference.get_scores([term])) / reference.idf[term] * idf
        np.testing.assert_allclose(ours.scores(term), expected, rtol=1e-4, atol=1e-6)


def test_bm25_returns_only_matches_and_breaks_ties_by_position():
    index = BM25Index(["alpha beta", "alpha beta", "gamma"])
    assert [i for i, _ in index.search("alpha", 5)] == [0, 1]
    assert index.search("unknown", 5) == []
    with pytest.raises(ValueError):
        BM25Index([])


def test_flat_index_is_exact_cosine_and_survives_saving(tmp_path):
    rng = np.random.default_rng(1)
    matrix, query = rng.normal(size=(200, 16)), rng.normal(size=16)
    index = FlatIndex(matrix)
    index.save(tmp_path / "v.npy")
    cosine = matrix @ query / np.linalg.norm(matrix, axis=1) / np.linalg.norm(query)
    for candidate in (index, FlatIndex.load(tmp_path / "v.npy")):
        found = candidate.search(query, 10)
        assert [i for i, _ in found] == list(np.argsort(-cosine)[:10])
        np.testing.assert_allclose([s for _, s in found], np.sort(cosine)[::-1][:10], rtol=1e-5)
    assert len(index.search(query, 999)) == 200
    with pytest.raises(ValueError, match="dimensions"):
        index.search(np.ones(3), 1)


def test_rrf_rewards_agreement_between_rankings():
    fused = reciprocal_rank_fusion([[1, 2, 3], [3, 4, 1]], k=60)
    assert [doc for doc, _ in fused] == [1, 3, 2, 4]
    assert fused[0][1] == pytest.approx(1 / 61 + 1 / 63)


@pytest.mark.parametrize("mode", MODES)
def test_every_mode_finds_the_obvious_passage(retriever, mode):
    hits = retriever.search("Parameterized queries stop SQL injection.", 3, mode)
    assert hits[0].passage["id"] == "cwe:89#001"
    assert len(hits) <= 3
    assert (hits[0].bm25_rank is None) == (mode == "dense")
    assert (hits[0].dense_rank is None) == (mode == "bm25")


def test_index_of_another_corpus_is_rejected(retriever):
    with pytest.raises(ValueError, match="different sizes"):
        HybridRetriever(retriever.passages[:2], retriever.bm25, retriever.vectors, retriever.encoder, retriever.reranker)
