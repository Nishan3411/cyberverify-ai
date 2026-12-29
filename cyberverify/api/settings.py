"""Runtime settings. Everything comes from environment variables; see `.env.example`."""

from __future__ import annotations

import os
from dataclasses import dataclass, field
from pathlib import Path

from .. import config as c


def _flag(name: str, default: bool) -> bool:
    return os.environ.get(name, str(int(default))).strip().lower() in {"1", "true", "yes", "on"}


def _number(name: str, default: int, low: int, high: int) -> int:
    raw = os.environ.get(name, "").strip()
    try:
        value = int(raw) if raw else default
    except ValueError:
        raise SystemExit(f"{name} must be a whole number, got {raw!r}") from None
    if not low <= value <= high:
        raise SystemExit(f"{name} must be between {low} and {high}, got {value}")
    return value


@dataclass(frozen=True)
class Settings:
    host: str = field(default_factory=lambda: os.environ.get("CYBERVERIFY_HOST", "127.0.0.1"))
    port: int = field(default_factory=lambda: _number("CYBERVERIFY_PORT", 7250, 1, 65535))
    state_dir: Path = c.STATE_DIR
    web_dir: Path = field(default_factory=lambda: Path(os.environ.get("CYBERVERIFY_WEB_DIR", c.ROOT / "frontend" / "out")))
    allowed_hosts: tuple[str, ...] = field(
        default_factory=lambda: tuple(
            h.strip() for h in os.environ.get("CYBERVERIFY_ALLOWED_HOSTS", "127.0.0.1,localhost").split(",") if h.strip()
        )
    )
    owner_token: str | None = field(default_factory=lambda: os.environ.get("CYBERVERIFY_OWNER_TOKEN") or None)
    key_rate: int = field(default_factory=lambda: _number("CYBERVERIFY_KEY_RATE_PER_MINUTE", 30, 1, 10_000))
    web_rate: int = field(default_factory=lambda: _number("CYBERVERIFY_WEB_RATE_PER_MINUTE", 20, 1, 10_000))
    max_pending: int = field(default_factory=lambda: _number("CYBERVERIFY_MAX_PENDING", 8, 1, 200))
    shutdown_seconds: int = field(default_factory=lambda: _number("CYBERVERIFY_SHUTDOWN_SECONDS", 20, 1, 300))
    trust_proxy: bool = field(default_factory=lambda: _flag("CYBERVERIFY_TRUST_PROXY", False))
    secure_cookies: bool = field(default_factory=lambda: _flag("CYBERVERIFY_SECURE_COOKIES", False))
