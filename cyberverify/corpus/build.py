"""Download the pinned sources and write `data/corpus.jsonl`.

The build is deterministic: same lock file in, byte-identical corpus out. The summary stores
the corpus SHA-256, and the index and every evaluation run record it.
"""

from __future__ import annotations

import json
from collections import Counter
from concurrent.futures import ThreadPoolExecutor
from pathlib import Path

import httpx

from .. import config as c
from . import parsers
from .fetch import USER_AGENT, LockFile, atomic_write, download, read_single_xml, sha256
from .sources import (
    CWE_URL, GSA_PAGES, NIST_63B_SECTIONS, OSCAL_FILES, OWASP_EXCLUDED, RAW, SOURCES, topic_for_document,
)
from .text import segment


def _owasp_files(client: httpx.Client, lock: LockFile) -> list[str]:
    """Sheet names at the pinned commit: from the lock file when present, else from GitHub."""
    locked = sorted(k.split("/", 1)[1] for k in lock.entries if k.startswith("owasp/"))
    if locked:
        return locked
    listing = download(client, f"https://api.github.com/repos/OWASP/CheatSheetSeries/git/trees/{c.OWASP_COMMIT}?recursive=1")
    paths = [node["path"] for node in json.loads(listing)["tree"]]
    names = [p.removeprefix("cheatsheets/") for p in paths if p.startswith("cheatsheets/") and p.endswith(".md")]
    return sorted(n for n in names if n.removesuffix(".md") not in OWASP_EXCLUDED)


def plan(client: httpx.Client, lock: LockFile) -> dict[str, str]:
    """`{relative path: URL}` of every file in the corpus."""
    files = {
        f"owasp/{name}": f"{RAW}/OWASP/CheatSheetSeries/{c.OWASP_COMMIT}/cheatsheets/{name}"
        for name in _owasp_files(client, lock)
    }
    files |= {
        f"nist-800-63b/{s}.html": f"{RAW}/usnistgov/800-63-4/{c.NIST_63_COMMIT}/sp800-63b/{s}/index.html"
        for s in NIST_63B_SECTIONS
    }
    files |= {f"gsa-https/{p}.md": f"{RAW}/GSA/https/{c.GSA_HTTPS_COMMIT}/pages/{p}.md" for p in GSA_PAGES}
    files |= {f"{key}/catalog.json": url for key, url in OSCAL_FILES.items()}
    files["cwe/cwec.xml.zip"] = CWE_URL
    return files


def fetch_sources(raw_dir: Path = c.RAW_DIR, lock_path: Path = c.SOURCES_LOCK) -> int:
    """Download whatever is missing or stale and verify it against the lock file."""
    lock = LockFile(lock_path)
    with httpx.Client(headers={"User-Agent": USER_AGENT}, timeout=60, follow_redirects=True) as client:
        files = plan(client, lock)
        missing = {k: u for k, u in files.items() if not lock.matches(k, u, raw_dir / k)}
        with ThreadPoolExecutor(max_workers=6) as pool:
            payloads = pool.map(lambda item: (*item, download(client, item[1])), missing.items())
            for key, url, data in payloads:
                lock.verify(key, url, data)
                atomic_write(raw_dir / key, data)
    lock.save()
    return len(missing)


def load_documents(raw_dir: Path = c.RAW_DIR) -> list[parsers.Document]:
    documents: list[parsers.Document | None] = []
    for path in sorted((raw_dir / "owasp").glob("*.md")):
        documents.append(
            parsers.parse_markdown(
                path.read_text("utf-8"), doc_id=f"owasp:{path.stem}", source="owasp",
                url=f"https://cheatsheetseries.owasp.org/cheatsheets/{path.stem}.html",
                fallback_title=path.stem.replace("_", " "),
            )
        )
    for name in NIST_63B_SECTIONS:
        path = raw_dir / "nist-800-63b" / f"{name}.html"
        if path.exists():
            documents.append(
                parsers.parse_nist_html(
                    path.read_text("utf-8"), doc_id=f"nist-800-63b:{name}", source="nist-800-63b",
                    url=f"https://pages.nist.gov/800-63-4/sp800-63b/{name}/",
                )
            )
    for path in sorted((raw_dir / "gsa-https").glob("*.md")):
        documents.append(
            parsers.parse_markdown(
                path.read_text("utf-8"), doc_id=f"gsa-https:{path.stem}", source="gsa-https",
                # https.cio.gov no longer resolves, so cite the archived page at the pinned commit.
                url=f"https://github.com/GSA/https/blob/{c.GSA_HTTPS_COMMIT}/pages/{path.name}",
                fallback_title=path.stem,
            )
        )
    for key in OSCAL_FILES:
        path = raw_dir / key / "catalog.json"
        if path.exists():
            documents.extend(
                parsers.parse_oscal(
                    path.read_text("utf-8"), source=key, title=SOURCES[key].name.replace(" (SSDF)", "") + ":",
                    url=SOURCES[key].homepage,
                )
            )
    archive = raw_dir / "cwe" / "cwec.xml.zip"
    if archive.exists():
        documents.extend(parsers.parse_cwe(read_single_xml(archive.read_bytes())))
    return [d for d in documents if d is not None]


def to_passages(documents: list[parsers.Document]) -> list[dict]:
    passages: list[dict] = []
    seen_text: set[str] = set()
    for doc in documents:
        info = SOURCES[doc.source]
        topic = topic_for_document(doc.doc_id, doc.title)
        number = 0
        for section in doc.sections:
            for text in segment(section.blocks):
                if len(text) < 40 or text in seen_text:  # headings-only stubs and exact duplicates
                    continue
                seen_text.add(text)
                number += 1
                passages.append(
                    {
                        "id": f"{doc.doc_id}#{number:03d}",
                        "doc_id": doc.doc_id,
                        "source": doc.source,
                        "title": doc.title,
                        "section": section.heading,
                        "topic": topic,
                        "text": text,
                        "url": section.url,
                        "version": info.version,
                        "license": info.license,
                    }
                )
    return passages


def write_corpus(passages: list[dict], path: Path = c.CORPUS_PATH, summary_path: Path = c.CORPUS_SUMMARY_PATH) -> dict:
    payload = "".join(json.dumps(p, ensure_ascii=False) + "\n" for p in passages).encode()
    atomic_write(path, payload)
    docs: dict[str, set[str]] = {}
    for p in passages:
        docs.setdefault(p["source"], set()).add(p["doc_id"])
    counts = Counter(p["source"] for p in passages)
    summary = {
        "sha256": sha256(payload),
        "passages": len(passages),
        "documents": sum(map(len, docs.values())),
        "mean_words": round(sum(len(p["text"].split()) for p in passages) / max(1, len(passages)), 1),
        "sources": [
            {**vars(SOURCES[k]), "documents": len(docs[k]), "passages": counts[k]} for k in SOURCES if k in docs
        ],
        "topics": dict(Counter(p["topic"] for p in passages).most_common()),
    }
    atomic_write(summary_path, (json.dumps(summary, indent=2) + "\n").encode())
    return summary


def load_corpus(path: Path = c.CORPUS_PATH) -> list[dict]:
    if not path.exists():
        raise FileNotFoundError(f"{path} does not exist. Run `python -m cyberverify build` first.")
    with path.open(encoding="utf-8") as handle:
        return [json.loads(line) for line in handle]
