"""Hardened downloads with checksums.

Adapted from the owner's earlier FinalYear repository (`src/cybersecurity/io_utils.py`):
HTTPS only, size caps, retries, atomic writes, and ZIP reads that never touch member paths.

Every file is recorded in `sources.lock.json`. On later runs a changed checksum is an error,
so two people who build the corpus from the same commit get byte-identical inputs.
"""

from __future__ import annotations

import hashlib
import io
import json
import time
import zipfile
from pathlib import Path

import httpx

USER_AGENT = "CyberVerify-corpus-builder/2.0"
MAX_DOWNLOAD_BYTES = 60 * 1024 * 1024
MAX_UNZIPPED_BYTES = 250 * 1024 * 1024


class ChecksumMismatch(RuntimeError):
    """A pinned file no longer has the locked SHA-256."""


def sha256(data: bytes) -> str:
    return hashlib.sha256(data).hexdigest()


def atomic_write(path: Path, data: bytes) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    tmp = path.with_name(f".{path.name}.tmp")
    tmp.write_bytes(data)
    tmp.replace(path)


def download(client: httpx.Client, url: str, *, retries: int = 3, max_bytes: int = MAX_DOWNLOAD_BYTES) -> bytes:
    """GET an HTTPS URL with retries and a streaming size cap."""
    if not url.startswith("https://"):
        raise ValueError(f"only https downloads are allowed: {url!r}")
    error: Exception | None = None
    for attempt in range(retries):
        try:
            with client.stream("GET", url) as response:
                response.raise_for_status()
                chunks, total = [], 0
                for chunk in response.iter_bytes():
                    total += len(chunk)
                    if total > max_bytes:
                        raise ValueError(f"{url} is larger than {max_bytes} bytes")
                    chunks.append(chunk)
            if not total:
                raise ValueError(f"{url} returned an empty body")
            return b"".join(chunks)
        except httpx.HTTPError as exc:
            error = exc
            if isinstance(exc, httpx.HTTPStatusError) and exc.response.status_code == 404:
                break
            time.sleep(1.5 * (attempt + 1))
    raise RuntimeError(f"download failed: {url}: {error}") from error


def read_single_xml(archive: bytes, *, max_bytes: int = MAX_UNZIPPED_BYTES) -> bytes:
    """Return the only XML member of a ZIP. Nothing is extracted to disk, so paths cannot escape."""
    with zipfile.ZipFile(io.BytesIO(archive)) as zf:
        members = [m for m in zf.infolist() if m.filename.lower().endswith(".xml")]
        if len(members) != 1:
            raise ValueError(f"expected exactly one XML file in the archive, found {len(members)}")
        if members[0].file_size > max_bytes:
            raise ValueError("archive member is too large")
        with zf.open(members[0]) as handle:
            data = handle.read(max_bytes + 1)
    if len(data) > max_bytes:
        raise ValueError("archive member is larger than its header claims")
    return data


class LockFile:
    """`{relative path: {url, sha256, bytes}}`, checked in to the repository."""

    def __init__(self, path: Path) -> None:
        self.path = path
        self.entries: dict[str, dict] = json.loads(path.read_text()) if path.exists() else {}

    def verify(self, key: str, url: str, data: bytes) -> None:
        digest = sha256(data)
        locked = self.entries.get(key)
        if locked and locked["url"] == url and locked["sha256"] != digest:
            raise ChecksumMismatch(f"{key}: expected {locked['sha256'][:12]}, got {digest[:12]} from {url}")
        self.entries[key] = {"url": url, "sha256": digest, "bytes": len(data)}

    def matches(self, key: str, url: str, file: Path) -> bool:
        locked = self.entries.get(key)
        return bool(locked and locked["url"] == url and file.is_file() and sha256(file.read_bytes()) == locked["sha256"])

    def save(self) -> None:
        atomic_write(self.path, (json.dumps(self.entries, indent=1, sort_keys=True) + "\n").encode())
