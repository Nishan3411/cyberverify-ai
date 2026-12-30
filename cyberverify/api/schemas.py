"""Request and response bodies. The response models also document the public API."""

from __future__ import annotations

from typing import Literal

from pydantic import BaseModel, ConfigDict, Field, StringConstraints
from typing_extensions import Annotated

Verdict = Literal["SUPPORTS", "REFUTES", "NOT_ENOUGH_INFO"]
Name = Annotated[str, StringConstraints(strip_whitespace=True, min_length=1, max_length=60)]


class _Request(BaseModel):
    model_config = ConfigDict(extra="forbid")


class ClaimRequest(_Request):
    claim: str = Field(max_length=2000, examples=["HTTPS guarantees that a website is trustworthy."])


class TextRequest(_Request):
    text: str = Field(max_length=8000, description="Free text. Each checkable sentence is verified on its own.")
    max_claims: int = Field(5, ge=1, le=8)


class SearchRequest(_Request):
    query: str = Field(min_length=2, max_length=400)
    k: int = Field(10, ge=1, le=20)
    mode: Literal["bm25", "dense", "hybrid", "hybrid+rerank"] = "hybrid+rerank"


class CompareRequest(_Request):
    left: str = Field(min_length=1, max_length=200)
    right: str = Field(min_length=1, max_length=200)


class LoginRequest(_Request):
    token: str = Field(min_length=1, max_length=200)


class KeyRequest(_Request):
    name: Name
    rate_per_minute: int | None = Field(None, ge=1, le=10_000)


class ReviewRequest(_Request):
    reviewer: Name
    label: Verdict
    evidence_ok: bool | None = None
    note: str = Field("", max_length=1000)


class Evidence(BaseModel):
    passage_id: str
    source: str
    title: str
    section: str
    stance: Literal["SUPPORTS", "REFUTES", "RELATED"] = Field(description="What this passage says about the claim.")
    strength: float = Field(description="Relevance times NLI probability for that stance.")
    relevance: float
    quote: str = Field(description="The sentence that carries the stance, copied verbatim from the source.")
    passage: str
    url: str
    quote_url: str = Field(description="Opens the source with the quote highlighted, where the browser supports it.")
    version: str
    license: str


class Timing(BaseModel):
    retrieval: int
    reading: int
    total: int


class VerifyResponse(BaseModel):
    claim: str
    verdict: Verdict
    confidence: float = Field(description="Probability scaled on a small AI-labelled dev set. It tends to be too high on unfamiliar claims.")
    probabilities: dict[Verdict, float]
    conflicting_evidence: bool
    explanation: str
    evidence: list[Evidence]
    timing_ms: Timing


class TextResponse(BaseModel):
    results: list[VerifyResponse]


class SearchHit(BaseModel):
    passage_id: str
    source: str
    title: str
    section: str
    text: str
    url: str
    version: str
    license: str
    score: float
    bm25_rank: int | None
    dense_rank: int | None


class SearchResponse(BaseModel):
    query: str
    mode: str
    hits: list[SearchHit]


class Problem(BaseModel):
    detail: str
