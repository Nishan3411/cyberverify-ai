"""Local run tracking: one JSON file per run under `artifacts/runs/`.

MLflow would bring a server, a database and dozens of packages for a handful of runs. The file
keeps what makes a run comparable: parameters, metrics, data hashes, commit and environment.
"""

from __future__ import annotations

import json
import platform
import subprocess
from datetime import UTC, datetime
from pathlib import Path

from .. import config as c

RUNS_DIR = c.ARTIFACTS_DIR / "runs"


def _git(*args: str) -> str:
    try:
        return subprocess.run(["git", *args], cwd=c.ROOT, capture_output=True, text=True, timeout=5, check=True).stdout.strip()
    except (OSError, subprocess.SubprocessError):
        return ""


def environment() -> dict:
    import torch
    import transformers

    from ..retrieval.models import device

    return {
        "commit": _git("rev-parse", "--short", "HEAD") or "unknown",
        # Generated artifacts do not count: only code and benchmark changes make a run unreproducible.
        "uncommitted_changes": bool(_git("status", "--porcelain", "--", "cyberverify", "benchmark")),
        "python": platform.python_version(), "torch": torch.__version__, "transformers": transformers.__version__,
        "device": device(), "machine": f"{platform.system()} {platform.machine()}",
    }


def log_run(kind: str, params: dict, metrics: dict, runs_dir: Path = RUNS_DIR) -> dict:
    created = datetime.now(UTC)
    run = {
        "id": f"{created:%Y%m%d-%H%M%S}-{kind}", "kind": kind, "created_at": created.strftime("%Y-%m-%dT%H:%M:%SZ"),
        "params": params, "metrics": metrics, "environment": environment(),
    }
    runs_dir.mkdir(parents=True, exist_ok=True)
    (runs_dir / f"{run['id']}.json").write_text(json.dumps(run, indent=2) + "\n")
    return run


def list_runs(runs_dir: Path = RUNS_DIR) -> list[dict]:
    return [json.loads(p.read_text()) for p in sorted(runs_dir.glob("*.json"), reverse=True)]
