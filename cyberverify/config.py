"""Paths, labels, pinned source versions and pinned model revisions."""

from __future__ import annotations

import os
from dataclasses import dataclass
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
DATA_DIR = Path(os.environ.get("CYBERVERIFY_DATA_DIR", ROOT / "data"))
RAW_DIR = DATA_DIR / "raw"
CORPUS_PATH = DATA_DIR / "corpus.jsonl"
CORPUS_SUMMARY_PATH = DATA_DIR / "corpus_summary.json"
INDEX_DIR = DATA_DIR / "index"
STATE_DIR = Path(os.environ.get("CYBERVERIFY_STATE_DIR", DATA_DIR / "state"))

BENCHMARK_DIR = ROOT / "benchmark"
ARTIFACTS_DIR = ROOT / "artifacts"
CALIBRATION_PATH = ARTIFACTS_DIR / "calibration.json"
SOURCES_LOCK = ROOT / "sources.lock.json"

SUPPORTS = "SUPPORTS"
REFUTES = "REFUTES"
NEI = "NOT_ENOUGH_INFO"
LABELS: tuple[str, str, str] = (SUPPORTS, REFUTES, NEI)

# --- Pinned source versions -------------------------------------------------
# Changing any of these changes passage IDs, so the benchmark must be re-resolved
# (`python -m cyberverify benchmark check`) after an upgrade.
OWASP_COMMIT = "eba0e19020c2f584d4f2d1bb42698add98d0d30d"  # 2026-12-29
GSA_HTTPS_COMMIT = "8271c90458204ca79220ea266fa88d6ed2c8515c"  # 2024-02-21
NIST_63_COMMIT = "4f2487bb81adecdc84ccaac6920bf0b500b379ae"  # 2025-08-26
NIST_OSCAL_COMMIT = "f0de6d8d8c059d374f15e0ae07508d82e370fc1d"  # 2026-10-22
CWE_VERSION = "5.0"

LICENSE_OWASP = "CC BY-SA 4.0"
LICENSE_CWE = "MITRE CWE Terms of Use"
LICENSE_USGOV = "Public domain (US Government work)"
LICENSE_CC0 = "CC0 1.0 / US public domain"


@dataclass(frozen=True)
class ModelSpec:
    """A Hugging Face model pinned to a revision."""

    name: str
    revision: str
    license: str
