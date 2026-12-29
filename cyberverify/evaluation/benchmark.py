"""Benchmark construction, validation and loading.

Claims are written in two plain-text source files that quote the evidence. This module finds
each quote in the pinned corpus, fills in passage IDs and URLs, and assigns whole topic groups
to `dev` or `test`, so related claims never sit on both sides of the split. Two more splits are
separate files: `challenge` holds claims in everyday wording, written before looking at the corpus,
and `absolute` holds claims such as "X always prevents Y", half of them true.

Every label was proposed by an AI model. `label_origin` and `human_verified` say so in every
record, and human reviews are kept in a separate file (see `reviews.py`).
"""

from __future__ import annotations

import hashlib
import json
from collections import Counter
from pathlib import Path

from .. import config as c

CLAIMS_PATH = c.BENCHMARK_DIR / "claims.jsonl"
SOURCE_DIR = c.BENCHMARK_DIR / "source"
LABEL_CODES = {"S": c.SUPPORTS, "R": c.REFUTES, "N": c.NEI}
SPLITS = ("dev", "test", "challenge", "absolute")
EXTRA = {"challenge": "everyday", "absolute": "absolute"}  # split and file name: kind of claim
DEV_FRACTION = 0.4


class BenchmarkError(ValueError):
    pass


def _rows(path: Path, columns: int) -> list[list[str]]:
    rows = []
    for number, line in enumerate(path.read_text("utf-8").splitlines(), 1):
        if not line.strip() or line.startswith("#"):
            continue
        cells = [cell.strip() for cell in line.split(" ~ ")]
        if len(cells) != columns:
            raise BenchmarkError(f"{path.name}:{number}: expected {columns} columns, found {len(cells)}")
        rows.append(cells)
    return rows


def assign_splits(records: list[dict]) -> dict[str, str]:
    """Assign each group to a split, keeping the three labels close to 40% dev and 60% test.

    Groups are visited in hash order, which has nothing to do with difficulty, and each goes
    to the side where it reduces the label imbalance most.
    """
    by_group: dict[str, Counter] = {}
    for r in records:
        by_group.setdefault(r["group"], Counter())[r["label"]] += 1
    totals = Counter(r["label"] for r in records)
    dev: Counter = Counter()
    splits = {}

    def distance(counts: Counter) -> float:
        return sum((counts[label] / totals[label] - DEV_FRACTION) ** 2 for label in totals)

    for group in sorted(by_group, key=lambda g: hashlib.sha256(f"cyberverify:{g}".encode()).hexdigest()):
        if distance(dev + by_group[group]) < distance(dev):
            splits[group] = "dev"
            dev += by_group[group]
        else:
            splits[group] = "test"
    return splits


def compile_benchmark(corpus: list[dict], source_dir: Path = SOURCE_DIR) -> list[dict]:
    """Resolve the source files against a corpus. Fails if a quote is missing or a claim repeats."""
    passages_by_doc: dict[str, list[dict]] = {}
    for p in corpus:
        passages_by_doc.setdefault(p["doc_id"], []).append(p)
    records, problems = [], []

    def add(code: str, group: str, kind: str, claim: str, doc_id: str, quote: str, rationale: str) -> None:
        evidence = []
        if code != "N":
            wanted = " ".join(quote.split())
            hits = [p for p in passages_by_doc.get(doc_id, []) if wanted in " ".join(p["text"].split())]
            if not hits:
                problems.append(f"quote not found in {doc_id}: {quote[:80]!r}")
            evidence = [{"passage_id": p["id"], "quote": wanted, "url": p["url"]} for p in hits]
        records.append(
            {"claim": claim, "label": LABEL_CODES[code], "group": group, "kind": kind, "evidence": evidence, "rationale": rationale}
        )

    for code, group, kind, claim, doc_id, quote, rationale in _rows(source_dir / "claims_with_evidence.txt", 7):
        add(code, group, kind, claim, doc_id, quote, rationale)
    for group, kind, claim, rationale in _rows(source_dir / "claims_not_enough_info.txt", 4):
        add("N", group, kind, claim, "", "", rationale)
    main = len(records)
    for split, kind in EXTRA.items():
        if (source_dir / f"{split}.txt").exists():
            for code, claim, doc_id, quote, rationale in _rows(source_dir / f"{split}.txt", 5):
                add(code, split, kind, claim, doc_id, quote, rationale)

    repeated = [text for text, n in Counter(r["claim"].lower() for r in records).items() if n > 1]
    problems.extend(f"duplicate claim: {text!r}" for text in repeated)
    if problems:
        raise BenchmarkError("\n".join(problems))

    splits = assign_splits(records[:main]) | {split: split for split in EXTRA}
    return [
        {
            "id": f"CV-{number:04d}", **r, "split": splits[r["group"]],
            "label_origin": "ai:claude", "human_verified": False,
        }
        for number, r in enumerate(records, 1)
    ]


def save(records: list[dict], path: Path = CLAIMS_PATH) -> None:
    path.write_text("".join(json.dumps(r, ensure_ascii=False) + "\n" for r in records), "utf-8")


def load(split: str | None = None, path: Path = CLAIMS_PATH) -> list[dict]:
    records = [json.loads(line) for line in path.read_text("utf-8").splitlines() if line]
    return [r for r in records if split is None or r["split"] == split]


def summary(records: list[dict]) -> dict:
    return {
        split: dict(Counter(r["label"] for r in records if r["split"] == split)) | {"total": sum(r["split"] == split for r in records)}
        for split in SPLITS
    }
