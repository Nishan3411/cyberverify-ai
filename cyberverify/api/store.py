"""SQLite state: the owner token, API keys, daily usage and human reviews of the benchmark.

Secrets are random 256-bit tokens, so a plain SHA-256 digest is a safe way to store them. Slow
password hashing exists to protect guessable, human-chosen secrets, and none are used here.
"""

from __future__ import annotations

import hashlib
import hmac
import secrets
import sqlite3
import threading
from contextlib import contextmanager
from datetime import UTC, datetime
from pathlib import Path

SCHEMA_VERSION = 1
SCHEMA = """
CREATE TABLE meta (key TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE api_keys (
    id INTEGER PRIMARY KEY, name TEXT NOT NULL, prefix TEXT NOT NULL, digest TEXT NOT NULL UNIQUE,
    rate_per_minute INTEGER NOT NULL, created_at TEXT NOT NULL, revoked_at TEXT
);
CREATE TABLE usage (
    key_id INTEGER NOT NULL REFERENCES api_keys(id), day TEXT NOT NULL, requests INTEGER NOT NULL,
    PRIMARY KEY (key_id, day)
);
CREATE TABLE reviews (
    claim_id TEXT NOT NULL, reviewer TEXT NOT NULL, label TEXT NOT NULL, evidence_ok INTEGER,
    note TEXT NOT NULL, claim_sha256 TEXT NOT NULL, created_at TEXT NOT NULL,
    PRIMARY KEY (claim_id, reviewer)
);
"""


def digest(secret: str) -> str:
    return hashlib.sha256(secret.encode()).hexdigest()


def now() -> str:
    return datetime.now(UTC).strftime("%Y-%m-%dT%H:%M:%SZ")


class Store:
    def __init__(self, state_dir: Path) -> None:
        state_dir.mkdir(parents=True, exist_ok=True)
        self.path = state_dir / "cyberverify.db"
        self._lock = threading.Lock()
        self._db = sqlite3.connect(self.path, check_same_thread=False, isolation_level=None)
        self._db.row_factory = sqlite3.Row
        self._db.execute("PRAGMA journal_mode=WAL")
        self._db.execute("PRAGMA foreign_keys=ON")
        self.path.chmod(0o600)
        version = self._db.execute("PRAGMA user_version").fetchone()[0]
        if version == 0:
            with self._tx() as db:
                for statement in SCHEMA.split(";"):
                    if statement.strip():
                        db.execute(statement)
                db.execute(f"PRAGMA user_version = {SCHEMA_VERSION}")
        elif version > SCHEMA_VERSION:
            raise RuntimeError(f"{self.path} was written by a newer version (schema {version})")

    @contextmanager
    def _tx(self):
        with self._lock:
            self._db.execute("BEGIN IMMEDIATE")
            try:
                yield self._db
                self._db.commit()
            except BaseException:
                self._db.rollback()
                raise

    def _read(self, sql: str, args: tuple = ()) -> list[sqlite3.Row]:
        with self._lock:
            return self._db.execute(sql, args).fetchall()

    def close(self) -> None:
        with self._lock:
            self._db.close()

    # --- Owner token ---

    def ensure_owner_token(self, configured: str | None, *, reset: bool = False) -> str | None:
        """Store the configured token, or create one. Returns a new token once so it can be shown."""
        existing = self._read("SELECT value FROM meta WHERE key = 'owner_token'")
        if configured:
            token, fresh = configured, None
        elif existing and not reset:
            return None
        else:
            token = fresh = secrets.token_urlsafe(24)
        with self._tx() as db:
            db.execute("INSERT OR REPLACE INTO meta VALUES ('owner_token', ?)", (digest(token),))
        return fresh

    def check_owner_token(self, token: str) -> bool:
        rows = self._read("SELECT value FROM meta WHERE key = 'owner_token'")
        return bool(rows) and hmac.compare_digest(rows[0]["value"], digest(token))

    # --- API keys ---

    def create_key(self, name: str, rate_per_minute: int) -> dict:
        """Create a key. The plain key is part of this return value only and is never stored."""
        key = f"cv_{secrets.token_urlsafe(32)}"
        with self._tx() as db:
            cursor = db.execute(
                "INSERT INTO api_keys (name, prefix, digest, rate_per_minute, created_at) VALUES (?, ?, ?, ?, ?)",
                (name, key[:9], digest(key), rate_per_minute, now()),
            )
        return {"id": cursor.lastrowid, "name": name, "key": key, "rate_per_minute": rate_per_minute}

    def find_key(self, key: str) -> dict | None:
        rows = self._read(
            "SELECT id, name, rate_per_minute FROM api_keys WHERE digest = ? AND revoked_at IS NULL", (digest(key),)
        )
        return dict(rows[0]) if rows else None

    def list_keys(self) -> list[dict]:
        return [
            dict(r)
            for r in self._read(
                "SELECT k.id, k.name, k.prefix, k.rate_per_minute, k.created_at, k.revoked_at, "
                "COALESCE(SUM(u.requests), 0) AS requests, MAX(u.day) AS last_used "
                "FROM api_keys k LEFT JOIN usage u ON u.key_id = k.id GROUP BY k.id ORDER BY k.id DESC"
            )
        ]

    def revoke_key(self, key_id: int) -> bool:
        with self._tx() as db:
            cursor = db.execute("UPDATE api_keys SET revoked_at = ? WHERE id = ? AND revoked_at IS NULL", (now(), key_id))
        return cursor.rowcount == 1

    def count_request(self, key_id: int) -> None:
        with self._tx() as db:
            db.execute(
                "INSERT INTO usage VALUES (?, ?, 1) ON CONFLICT (key_id, day) DO UPDATE SET requests = requests + 1",
                (key_id, now()[:10]),
            )

    # --- Reviews ---

    def save_review(self, claim: dict, reviewer: str, label: str, evidence_ok: bool | None, note: str) -> dict:
        """Save one person's judgement. The claim hash ties the review to the exact wording that was judged."""
        row = (
            claim["id"], reviewer, label, None if evidence_ok is None else int(evidence_ok), note,
            digest(claim["claim"]), now(),
        )
        with self._tx() as db:
            db.execute("INSERT OR REPLACE INTO reviews VALUES (?, ?, ?, ?, ?, ?, ?)", row)
        return self.reviews(claim["id"], reviewer)[0]

    def reviews(self, claim_id: str | None = None, reviewer: str | None = None) -> list[dict]:
        rows = self._read(
            "SELECT * FROM reviews WHERE (?1 IS NULL OR claim_id = ?1) AND (?2 IS NULL OR reviewer = ?2) "
            "ORDER BY claim_id, reviewer",
            (claim_id, reviewer),
        )
        return [dict(r) | {"evidence_ok": None if r["evidence_ok"] is None else bool(r["evidence_ok"])} for r in rows]
