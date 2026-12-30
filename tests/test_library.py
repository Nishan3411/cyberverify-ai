"""What the workspace shows about the knowledge base and about how a verdict was reached."""

import pytest

from cyberverify.api.library import Library
from cyberverify.verify.aggregate import Calibration
from cyberverify.verify.inspect import inspect
from cyberverify.verify.pipeline import ClaimError

from .conftest import make_passage

CLAIM = "MD5 and SHA-1 are used to store passwords."
RULES = {"must not be used": (0.01, 0.97, 0.02)}


def test_the_inspection_reaches_the_verdict_of_the_verifier(make_verifier):
    verifier = make_verifier(RULES)
    verdict, seen = verifier.verify(CLAIM), inspect(verifier, CLAIM)
    main = seen["modes"][seen["main_mode"]]
    assert (main["verdict"], main["confidence"], main["probabilities"]) == (verdict["verdict"], verdict["confidence"], verdict["probabilities"])
    assert set(main["passages"]) == {e["passage_id"] for e in verdict["evidence"]}


def test_every_candidate_says_which_search_found_it(make_verifier):
    seen = inspect(make_verifier(RULES), CLAIM)
    assert seen["candidates"] and all(c["bm25"] or c["dense"] for c in seen["candidates"])
    assert [c["fused_rank"] for c in seen["candidates"]] == list(range(1, seen["counts"]["fused"] + 1))
    both = sum(bool(c["bm25"] and c["dense"]) for c in seen["candidates"])
    assert seen["counts"]["both"] == both and seen["counts"]["bm25"] + seen["counts"]["dense"] - both == seen["counts"]["fused"]
    read = {c["passage_id"] for c in seen["candidates"] if c["read"]}
    assert read == {p for m in seen["modes"].values() for p in m["passages"]}


def test_each_mode_uses_its_own_threshold(make_verifier):
    strict = {"bm25": Calibration(abstain=0.99, temperature=1.0)}
    modes = inspect(make_verifier(RULES), CLAIM, strict)["modes"]
    assert modes["bm25"]["verdict"] == "NOT_ENOUGH_INFO" and modes["bm25"]["abstain"] == 0.99
    assert modes["hybrid"]["verdict"] == "REFUTES"


def test_words_carry_the_number_of_passages_that_contain_them(make_verifier):
    words = {w["word"]: w["passages"] for w in inspect(make_verifier(RULES), CLAIM)["words"]}
    assert words["password"] == 2 and words["md5"] == 1 and "and" not in words
    with pytest.raises(ClaimError):
        inspect(make_verifier(RULES), "Is MD5 safe?")


def test_a_document_keeps_its_passages_in_order(retriever):
    doc = Library(retriever).document("owasp:Passwords")
    assert [p["id"] for p in doc["text"]] == ["owasp:Passwords#001", "owasp:Passwords#002"]
    assert doc["passages"] == 2 and doc["id"] not in {d["id"] for d in doc["similar"]}
    assert Library(retriever).document("owasp:Nothing") is None


def test_mentions_come_from_the_text_and_work_in_both_directions(retriever):
    retriever.passages[1] = make_passage("owasp:Passwords#002", "This is about CWE-89, not about CWE-99999.")
    library = Library(retriever)
    assert [d["id"] for d in library.document("owasp:Passwords")["mentions"]] == ["cwe:89"]
    assert [d["id"] for d in library.document("cwe:89")["mentioned_by"]] == ["owasp:Passwords"]
    assert sum(bool(link.get("mentions")) for link in library.graph["links"]) == 1


def test_a_comparison_uses_every_passage_once(retriever):
    pairs = Library(retriever).compare("owasp:Passwords", "gsa-https:faq")["pairs"]
    assert len(pairs) <= 1 and all(p["left"].startswith("owasp:") and p["right"].startswith("gsa-https:") for p in pairs)
    assert Library(retriever).compare("owasp:Passwords", "owasp:Passwords") is None
    assert Library(retriever).compare("owasp:Passwords", "owasp:Nothing") is None


def test_shelves_refine_only_what_the_corpus_left_general():
    from cyberverify.api.shelves import shelf

    assert shelf("CWE-79: Cross-site Scripting", "Cross-site scripting") == "Cross-site scripting"
    general = {"CWE-362: Race Condition": "Concurrency", "CWE-1323: Improper Management of Sensitive Trace Data": "Hardware",
               "CWE-369: Divide By Zero": "Numbers and types", "CWE-59: Improper Link Resolution Before File Access": "Files and paths",
               "CWE-1071: Empty Code Block": "Code quality", "Drone Security Cheat Sheet": "Other"}
    assert {title: shelf(title, "General security") for title in general} == general
