"""Rate limiting, owner sessions and response headers."""

from __future__ import annotations

import base64
import hashlib
import re
import secrets
import threading
import time
from collections.abc import Callable
from pathlib import Path


class RateLimiter:
    """Token bucket per caller, held in memory: a restart refills every bucket."""

    def __init__(self, clock: Callable[[], float] = time.monotonic, max_callers: int = 10_000) -> None:
        self._clock, self._max_callers = clock, max_callers
        self._buckets: dict[str, tuple[float, float]] = {}
        self._lock = threading.Lock()

    def take(self, caller: str, per_minute: int, cost: int = 1) -> tuple[bool, int, int]:
        """Return `(allowed, remaining, retry_after_seconds)`. Denied calls cost nothing."""
        rate = per_minute / 60
        now = self._clock()
        with self._lock:
            if caller not in self._buckets and len(self._buckets) >= self._max_callers:
                # Evict the longest-idle caller: its bucket is the one most likely to be full again.
                del self._buckets[min(self._buckets, key=lambda k: self._buckets[k][1])]
            tokens, updated = self._buckets.get(caller, (float(per_minute), now))
            tokens = min(float(per_minute), tokens + (now - updated) * rate)
            if tokens >= cost:
                self._buckets[caller] = (tokens - cost, now)
                return True, int(tokens - cost), 0
            self._buckets[caller] = (tokens, now)
            return False, int(tokens), max(1, int((cost - tokens) / rate + 0.999))


class OwnerSessions:
    """Random session IDs for the web UI. Kept in memory, so a restart signs the owner out."""

    def __init__(self, lifetime: float = 8 * 3600, clock: Callable[[], float] = time.monotonic) -> None:
        self._lifetime, self._clock = lifetime, clock
        self._sessions: dict[str, float] = {}
        self._lock = threading.Lock()

    def create(self) -> str:
        session = secrets.token_urlsafe(32)
        with self._lock:
            self._drop_expired()
            self._sessions[session] = self._clock() + self._lifetime
        return session

    def valid(self, session: str | None) -> bool:
        with self._lock:
            self._drop_expired()
            return session in self._sessions if session else False

    def revoke(self, session: str | None) -> None:
        with self._lock:
            self._sessions.pop(session or "", None)

    def _drop_expired(self) -> None:
        now = self._clock()
        self._sessions = {s: end for s, end in self._sessions.items() if end > now}


BASE_HEADERS = {
    "X-Content-Type-Options": "nosniff",
    "X-Frame-Options": "DENY",
    "Referrer-Policy": "no-referrer",
    "Cross-Origin-Opener-Policy": "same-origin",
    "Permissions-Policy": "camera=(), microphone=(), geolocation=()",
}
_INLINE_SCRIPT = re.compile(rb"<script(?![^>]*\ssrc=)[^>]*>(.*?)</script>", re.S)


def content_security_policy(html: bytes = b"") -> str:
    """Strict policy that allows only the inline scripts found in this exact page, by hash.

    A Next.js export needs inline bootstrap scripts. Hashing them avoids 'unsafe-inline', so an
    injected script would still be blocked. Inline style attributes are allowed.
    """
    hashes = {
        f"'sha256-{base64.b64encode(hashlib.sha256(body).digest()).decode()}'"
        for body in _INLINE_SCRIPT.findall(html)
        if body
    }
    script = " ".join(["'self'", *sorted(hashes)])
    return (
        f"default-src 'none'; script-src {script}; style-src 'self' 'unsafe-inline'; img-src 'self' data:; "
        "font-src 'self'; connect-src 'self'; base-uri 'none'; form-action 'self'; frame-ancestors 'none'"
    )


def page_headers(path: Path) -> dict[str, str]:
    return {"Content-Security-Policy": content_security_policy(path.read_bytes()), "Cache-Control": "no-cache"}
