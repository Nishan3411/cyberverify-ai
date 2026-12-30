import numpy as np
import pytest

from cyberverify.config import NEI, REFUTES, SUPPORTS
from cyberverify.verify.aggregate import Calibration, class_probabilities, decide, fit, stance_scores
from cyberverify.verify.pipeline import ClaimError, quote_url, split_claims, validate_claim

CAL = Calibration(abstain=0.1, temperature=1.0)


def test_irrelevant_evidence_cannot_decide():
    """A confident NLI score on an off-topic passage must not beat the abstain threshold."""
    scores = stance_scores(np.array([[0.99, 0.0, 0.01]]), [-6.0])
    assert scores[0] < 0.01
    assert decide(*scores, CAL)[0] == NEI


def test_the_strongest_window_decides():
    support, refute = stance_scores(np.array([[0.1, 0.0, 0.9], [0.9, 0.05, 0.05], [0.0, 0.3, 0.7]]), [None, None, None])
    assert (support, refute) == (0.9, 0.3)
    assert decide(support, refute, CAL)[0] == SUPPORTS
    assert stance_scores(np.empty((0, 3)), []) == (0.0, 0.0)


def test_temperature_changes_confidence_but_never_the_verdict():
    scores = np.random.default_rng(2).uniform(0, 1, (200, 2))
    cold, warm = (class_probabilities(scores, Calibration(0.2, t)) for t in (0.5, 3.0))
    assert (cold.argmax(1) == warm.argmax(1)).all()
    assert cold.max(1).mean() > warm.max(1).mean()
    np.testing.assert_allclose(cold.sum(1), 1)


def test_fit_recovers_a_separating_threshold():
    scores = np.array([[0.9, 0.0]] * 10 + [[0.0, 0.9]] * 10 + [[0.2, 0.1]] * 10)
    gold = [SUPPORTS] * 10 + [REFUTES] * 10 + [NEI] * 10
    fitted = fit(scores, gold)
    assert 0.2 < fitted.abstain < 0.9
    assert [decide(*s, fitted)[0] for s in scores] == gold


def test_calibration_file_round_trip(tmp_path):
    CAL.save(tmp_path / "c.json", claims=3)
    assert Calibration.load(tmp_path / "c.json") == CAL


def test_claim_validation_messages():
    assert validate_claim("  MD5 is   broken for passwords. ") == "MD5 is broken for passwords."
    for text, message in [("MD5 bad", "full sentence"), ("Is MD5 safe to use?", "question"), ("word " * 200, "under 400")]:
        with pytest.raises(ClaimError, match=message):
            validate_claim(text)


def test_split_claims_skips_headings_but_keeps_list_items_and_single_lines():
    text = "Our new password rules\n\nMD5 is broken for passwords.\n- Argon2id resists GPU attacks\n1. TLS protects data in transit"
    assert split_claims(text) == ["MD5 is broken for passwords.", "Argon2id resists GPU attacks", "TLS protects data in transit"]
    assert split_claims("MD5 is safe for passwords") == ["MD5 is safe for passwords"]


def test_split_claims_skips_questions_fragments_and_repeats():
    text = "Summary\n1. MD5 is broken for passwords. Is SHA-1 any better?\n- MD5 is broken for passwords.\nArgon2id resists GPU attacks."
    assert split_claims(text) == ["MD5 is broken for passwords.", "Argon2id resists GPU attacks."]
    assert len(split_claims("\n".join(f"Rule number {i} applies here." for i in range(20)), 3)) == 3


def test_refuted_claim_cites_the_verbatim_sentence(make_verifier):
    result = make_verifier({"must not be used": (0.01, 0.97, 0.02)}).verify("MD5 and SHA-1 are used to store passwords.")
    top = result["evidence"][0]
    assert result["verdict"] == REFUTES
    assert top["passage_id"] == "owasp:Passwords#001"
    assert top["quote"] == "MD5 and SHA-1 must not be used to store passwords."
    assert all(e["quote"] in e["passage"] for e in result["evidence"])
    assert top["quote"] in result["explanation"]
    assert sum(result["probabilities"].values()) == pytest.approx(1, abs=1e-3)
    assert result["confidence"] == max(result["probabilities"].values())


def test_neutral_evidence_leads_to_abstention(make_verifier):
    result = make_verifier({}).verify("The average breach costs four million dollars.")
    assert result["verdict"] == NEI
    assert {e["stance"] for e in result["evidence"]} == {"RELATED"}
    assert "not proof that the claim is false" in result["explanation"]


def test_conflicting_sources_are_reported_with_both_sides_cited(make_verifier):
    rules = {"does not say": (0.02, 0.9, 0.08), "keep code": (0.95, 0.01, 0.04)}
    text = "HTTPS guarantees that the owner of the site is honest and queries keep code and data apart."
    result = make_verifier(rules).verify(text)
    assert result["conflicting_evidence"] is True
    assert {e["stance"] for e in result["evidence"][:2]} == {"SUPPORTS", "REFUTES"}  # both sides come first
    assert result["confidence"] < 0.6
    assert "opposite way" in result["explanation"]


def test_quote_links_use_text_fragments_only_where_they_can_match():
    passage = {"source": "owasp", "url": "https://x.org/a.html#hashing"}
    assert quote_url(passage, "Use MD5-free hashing") == "https://x.org/a.html#hashing:~:text=Use%20MD5%2Dfree%20hashing"
    long = quote_url(passage | {"url": "https://x.org/a"}, "one two three four five six seven eight nine ten eleven")
    assert long == "https://x.org/a#:~:text=one%20two%20three%20four%20five,seven%20eight%20nine%20ten%20eleven"
    assert quote_url(passage | {"source": "nist-800-53"}, "x y") == passage["url"]
