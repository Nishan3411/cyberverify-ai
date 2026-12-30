"""Record what the site shows, from the real knowledge base, models and benchmark.

    .venv/bin/python site/scripts/data.py      (from the repository root, after `python -m cyberverify build`)

data/archive.json   every document as [source, passages], in the order of the index
data/story.json     one claim from start to end, with the place of every candidate in the archive
data/claims.json    claims that a visitor can choose: 45 in everyday wording, and a few more
data/caution.json   the two strengths for each of the 188 held-out claims, so the threshold can be moved
data/report.json    the published evaluation, without the parts the site does not show
"""

from __future__ import annotations

import json
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parents[2]
sys.path.insert(0, str(ROOT))

from fastapi.testclient import TestClient  # noqa: E402

from cyberverify.api.app import create_app  # noqa: E402
from cyberverify.api.settings import Settings  # noqa: E402

STORY = "Users should be forced to change their password every 90 days."
MORE = [STORY, "HTTPS guarantees that a website is trustworthy.", "Parameterized queries prevent SQL injection.", "The average ransomware payment doubled last year."]
KEEP = ("passage_id", "source", "title", "section", "stance", "strength", "quote", "passage", "url", "quote_url", "version", "license")


def write(name: str, data: object) -> None:
    path = ROOT / "site/data" / name
    path.write_text(json.dumps(data, separators=(",", ":"), ensure_ascii=False) + "\n")
    print(f"{name}: {path.stat().st_size / 1024:.0f} KB", flush=True)


def main() -> None:
    import tempfile
    import time

    with tempfile.TemporaryDirectory() as folder:
        settings = Settings(state_dir=Path(folder), web_dir=Path(folder), web_rate=10_000, owner_token="only-for-this-script")
        with TestClient(create_app(settings), base_url="http://127.0.0.1") as client:

            def call(path: str, body: dict | None = None) -> dict:
                for _ in range(400):
                    r = client.get("/api" + path) if body is None else client.post("/api" + path, json=body)
                    if r.status_code != 503:
                        break
                    time.sleep(0.25)
                assert r.status_code == 200, (path, r.status_code, r.text[:300])
                return r.json()

            documents = call("/documents")["documents"]
            sources = list(dict.fromkeys(d["source"] for d in documents))
            write("archive.json", {"sources": sources, "documents": [[sources.index(d["source"]), d["passages"]] for d in documents]})
            first, at = {}, 0
            for d in documents:
                first[d["id"]], at = at, at + d["passages"]
            seen, result = call("/inspect", {"claim": STORY}), call("/verify", {"claim": STORY})
            place = {}
            for doc in dict.fromkeys(c["doc_id"] for c in seen["candidates"]):
                place |= {p["id"]: first[doc] + i for i, p in enumerate(call(f"/documents/{doc}")["text"])}
            write("story.json", {
                "claim": STORY, "words": seen["words"], "counts": seen["counts"], "verdict": result["verdict"],
                "read": [place[e["passage_id"]] for e in result["evidence"]], "evidence": [{k: e[k] for k in KEEP} for e in result["evidence"]],
                "found": [[place[c["passage_id"]], c["bm25"]["rank"] if c["bm25"] else 0, c["dense"]["rank"] if c["dense"] else 0] for c in seen["candidates"]],
            })

            benchmark = call("/benchmark")["claims"]
            wanted = [(c, None) for c in MORE] + [(c["claim"], c) for c in benchmark if c["split"] == "challenge"]
            out = []
            for text, known in wanted:
                r, m = call("/verify", {"claim": text}), call("/inspect", {"claim": text})
                out.append({
                    "label": known["label"] if known else None, "why": known["rationale"] if known else None,
                    "modes": {k: [v["verdict"], v["confidence"]] for k, v in m["modes"].items()},
                    "r": {k: r[k] for k in ("claim", "verdict", "confidence", "probabilities", "conflicting_evidence", "explanation", "timing_ms")} | {"evidence": [{k: e[k] for k in KEEP} for e in r["evidence"]]},
                })
            write("claims.json", out)

            rows, limit = [], 0.0
            for c in benchmark:
                if c["split"] == "dev":
                    continue
                m = call("/inspect", {"claim": c["claim"]})
                main_mode = m["modes"][m["main_mode"]]
                limit = main_mode["abstain"]
                rows.append([c["split"], c["label"], main_mode["support"], main_mode["refute"]])
            write("caution.json", {"abstain": limit, "claims": rows})
            report = call("/evaluation")
            write("report.json", {k: report[k] for k in report if k not in ("model_selection",)})


if __name__ == "__main__":
    main()
