"""Small stand-ins for the models, so unit tests are fast and need no downloads."""

from __future__ import annotations

import numpy as np
import pytest

from cyberverify.retrieval.bm25 import BM25Index
from cyberverify.retrieval.hybrid import HybridRetriever, searchable
from cyberverify.retrieval.vector_index import FlatIndex
from cyberverify.verify.aggregate import Calibration
from cyberverify.verify.pipeline import Verifier

TEXTS = {
    "owasp:Passwords#001": "MD5 and SHA-1 must not be used to store passwords. They are fast, so guessing is cheap. Use Argon2id instead.",
    "owasp:Passwords#002": "Argon2id is the recommended algorithm for password hashing.\n- Use at least 19 MiB of memory.",
    "cwe:89#001": "Parameterized queries keep code and data apart. This stops SQL injection in the statement they are used for.",
    "gsa-https:faq#001": "HTTPS guarantees that nobody changed the page on the way. HTTPS does not say that the owner of the site is honest.",
    "nist-800-53:ac-7#001": "Limit consecutive invalid logon attempts by a user.",
}


def make_passage(passage_id: str, text: str) -> dict:
    doc_id = passage_id.split("#")[0]
    return {
        "id": passage_id, "doc_id": doc_id, "source": doc_id.split(":")[0], "title": doc_id.split(":")[1], "section": "Rules",
        "topic": "general", "text": text, "url": f"https://example.org/{doc_id}", "version": "v1", "license": "CC0",
    }


class FakeEncoder:
    """Hashes characters into a fixed vector: deterministic, and similar strings get similar vectors."""

    def query(self, text: str) -> np.ndarray:
        vector = np.zeros(64)
        for a, b in zip(text.lower(), text.lower()[1:], strict=False):
            vector[(ord(a) * 31 + ord(b)) % 64] += 1
        return vector

    def documents(self, texts) -> np.ndarray:
        return np.array([self.query(t) for t in texts])


class FakeReranker:
    """Word overlap as a logit between about -4 and 4."""

    def score(self, query, texts):
        words = set(query.lower().rstrip(".").split())
        return [8.0 * len(words & set(t.lower().replace(".", "").split())) / len(words) - 4.0 for t in texts]


class FakeNLI:
    """Looks up the first rule whose key appears in the premise; everything else is neutral."""

    def __init__(self, rules: dict[str, tuple[float, float, float]]) -> None:
        self.rules, self.calls = rules, 0

    def predict(self, premises, hypothesis):
        self.calls += 1
        rows = [next((row for key, row in self.rules.items() if key in p), (0.02, 0.02, 0.96)) for p in premises]
        return np.array(rows, dtype=float).reshape(-1, 3)


@pytest.fixture
def passages() -> list[dict]:
    return [make_passage(i, t) for i, t in TEXTS.items()]


@pytest.fixture
def retriever(passages) -> HybridRetriever:
    texts = [searchable(p) for p in passages]
    return HybridRetriever(passages, BM25Index(texts), FlatIndex(FakeEncoder().documents(texts)), FakeEncoder(), FakeReranker())


@pytest.fixture
def make_verifier(retriever):
    def make(rules, **kwargs) -> Verifier:
        return Verifier(retriever, FakeNLI(rules), Calibration(abstain=0.1, temperature=1.0), **kwargs)

    return make
