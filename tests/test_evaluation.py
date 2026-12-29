import json

import numpy as np
import pytest
from sklearn.metrics import cohen_kappa_score, f1_score, precision_recall_fscore_support

from cyberverify.config import LABELS, NEI, REFUTES, SUPPORTS
from cyberverify.evaluation import benchmark, metrics, reviews, run
from cyberverify.api.store import digest


def test_retrieval_metrics_on_a_worked_example():
    ranked, relevant = ["a", "b", "c", "d"], {"b", "d", "z"}
    assert metrics.recall_at_k(ranked, relevant, 2) == pytest.approx(1 / 3)
    assert metrics.hit_at_k(ranked, relevant, 1) == 0
    assert metrics.reciprocal_rank(ranked, relevant) == 0.5
    assert metrics.reciprocal_rank(ranked, {"z"}) == 0
    with pytest.raises(ValueError):
        metrics.recall_at_k(ranked, set(), 1)


def test_classification_metrics_match_scikit_learn():
    rng = np.random.default_rng(3)
    gold, predicted = list(rng.choice(LABELS, 150)), list(rng.choice(LABELS, 150))
    assert metrics.macro_f1(gold, predicted) == pytest.approx(f1_score(gold, predicted, average="macro"))
    assert metrics.cohens_kappa(gold, predicted) == pytest.approx(cohen_kappa_score(gold, predicted))
    p, r, f, n = precision_recall_fscore_support(gold, predicted, labels=list(LABELS))
    ours = metrics.per_class(metrics.confusion_matrix(gold, predicted))
    for i, label in enumerate(LABELS):
        assert list(ours[label].values()) == pytest.approx([p[i], r[i], f[i], n[i]])


def test_calibration_error_on_a_worked_example():
    # One bin at 0.95 confidence with accuracy 0.5, one at 0.55 with accuracy 1.
    assert metrics.expected_calibration_error([0.95, 0.95, 0.55, 0.55], [True, False, True, True]) == pytest.approx(0.45)
    assert metrics.brier_score(np.array([[1.0, 0, 0], [0, 0, 1.0]]), [SUPPORTS, REFUTES]) == pytest.approx(1.0)
    assert sum(b["count"] for b in metrics.reliability_bins([0.0, 0.1, 1.0], [True, True, True])) == 3


def test_bootstrap_is_reproducible_and_covers_the_mean():
    values = np.random.default_rng(4).random(200)
    low, high = metrics.bootstrap_ci(lambda i: values[i].mean(), 200)
    assert low < values.mean() < high
    assert (low, high) == metrics.bootstrap_ci(lambda i: values[i].mean(), 200)
    assert metrics.paired_bootstrap_p([1] * 40, [0] * 20 + [1] * 20) < 0.01
    assert metrics.paired_bootstrap_p([1, 0], [1, 0]) == 1.0


# --- The committed benchmark ---


def test_benchmark_is_balanced_labelled_as_ai_written_and_cited():
    records = benchmark.load()
    assert len({r["id"] for r in records}) == len({r["claim"].lower() for r in records}) == len(records)
    for split in ("dev", "test"):
        counts = benchmark.summary(records)[split]
        assert min(counts[label] for label in LABELS) / counts["total"] > 0.28
    for r in records:
        assert r["label_origin"] == "ai:claude"
        assert r["human_verified"] is False
        assert r["rationale"]
        assert bool(r["evidence"]) == (r["label"] != NEI)


def test_no_topic_group_crosses_the_split():
    groups: dict[str, set[str]] = {}
    for r in benchmark.load():
        groups.setdefault(r["group"], set()).add(r["split"])
    assert all(len(splits) == 1 for splits in groups.values())


def test_compile_reports_missing_quotes_and_duplicates(tmp_path, passages):
    (tmp_path / "claims_with_evidence.txt").write_text(
        "S ~ g ~ paraphrase ~ MD5 is unfit for passwords. ~ owasp:Passwords ~ must not be used to store passwords ~ direct\n"
    )
    (tmp_path / "claims_not_enough_info.txt").write_text("g ~ statistic ~ Breaches doubled. ~ no figures\n")
    records = benchmark.compile_benchmark(passages, tmp_path)
    assert records[0]["evidence"][0]["passage_id"] == "owasp:Passwords#001"
    (tmp_path / "claims_not_enough_info.txt").write_text("g ~ statistic ~ MD5 is unfit for passwords. ~ repeat\n")
    with pytest.raises(benchmark.BenchmarkError, match="duplicate"):
        benchmark.compile_benchmark(passages, tmp_path)
    (tmp_path / "claims_not_enough_info.txt").write_text("only ~ two\n")
    with pytest.raises(benchmark.BenchmarkError, match="expected 4 columns"):
        benchmark.compile_benchmark(passages, tmp_path)


# --- Reviews and the committed report ---


def review(claim, label, text=None):
    return {"claim_id": claim["id"], "label": label, "claim_sha256": digest(text or claim["claim"]), "reviewer": "a"}


def test_agreement_ignores_reviews_of_old_wording_and_dev_claims():
    records = [
        {"id": "1", "claim": "A one.", "label": SUPPORTS, "split": "test"},
        {"id": "2", "claim": "B two.", "label": REFUTES, "split": "dev"},
        {"id": "3", "claim": "C three.", "label": NEI, "split": "test"},
    ]
    given = [review(records[0], SUPPORTS), review(records[1], REFUTES), review(records[2], NEI, "old wording")]
    result = reviews.agreement(given, records, {"1": {"predicted": REFUTES}})
    assert (result["reviewed"], result["agreement"], result["kappa"]) == (2, 1.0, 1.0)
    assert result["system"]["claims"] == 1
    assert result["system"]["accuracy"] == 0
    assert reviews.agreement([], records, {})["kappa"] is None


def test_committed_report_belongs_to_the_committed_benchmark():
    """Guards the published numbers: editing the claims without rerunning the evaluation fails here."""
    import hashlib

    report = json.loads(run.REPORT_PATH.read_text())
    params = report["run"]["params"]
    assert params["benchmark_sha256"] == hashlib.sha256(benchmark.CLAIMS_PATH.read_bytes()).hexdigest()
    records = {r["id"]: r for r in benchmark.load()}
    for split in run.EVAL_SPLITS:
        rows = [r for r in records.values() if r["split"] == split]
        hits = np.mean([report["predictions"][r["id"]]["predicted"] == r["label"] for r in rows])
        assert report["verdicts"][split][run.MAIN]["accuracy"]["value"] == pytest.approx(hits, abs=1e-3)
    calibration = json.loads((run.REPORT_PATH.parent / "calibration.json").read_text())
    assert calibration["abstain"] == params["abstain"]


def test_evaluation_runs_end_to_end_on_a_small_benchmark(tmp_path, monkeypatch, retriever, make_verifier, passages):
    """The whole evaluation with fake models: fitted on dev only, and every section is present."""
    from tests.conftest import FakeNLI

    rows = [
        ("S", "Parameterized queries stop SQL injection.", "cwe:89#001"), ("R", "MD5 and SHA-1 are used to store passwords.", "owasp:Passwords#001"),
        ("N", "The average breach costs four million dollars.", None),
    ]
    records = [
        {"id": f"{split}{i}", "claim": claim, "label": benchmark.LABEL_CODES[code], "group": split, "kind": "k", "split": split, "rationale": "r",
         "evidence": [{"passage_id": pid, "quote": "", "url": ""}] if pid else []}
        for split in benchmark.SPLITS for i, (code, claim, pid) in enumerate(rows)
    ]
    claims = tmp_path / "claims.jsonl"
    benchmark.save(records, claims)
    summary = tmp_path / "corpus_summary.json"
    summary.write_text(json.dumps({"sha256": "x"}))
    monkeypatch.setattr(benchmark, "CLAIMS_PATH", claims)
    monkeypatch.setattr(benchmark.load, "__defaults__", (None, claims))
    monkeypatch.setattr(run.c, "CORPUS_SUMMARY_PATH", summary)
    logged = {}
    monkeypatch.setattr(run, "log_run", lambda kind, params, values: logged.update(values) or {"id": "t", "params": params})
    monkeypatch.setattr(run.Calibration, "save", lambda self, **_: None)
    nli = FakeNLI({"must not": (0.01, 0.97, 0.02), "keep code": (0.95, 0.01, 0.04)})
    report = run.evaluate(retriever, nli, report_path=tmp_path / "report.json", say=lambda _: None)
    assert report["verdicts"]["test"][run.MAIN]["accuracy"]["value"] == 1.0
    assert report["errors"] == []
    assert logged["test_accuracy"] == 1.0
    assert set(report["calibration"]) == {"dev", *run.EVAL_SPLITS}
