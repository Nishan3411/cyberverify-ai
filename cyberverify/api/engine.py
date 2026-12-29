"""Runs the models: one background load, one worker, and a bounded queue in front of it."""

from __future__ import annotations

import asyncio
import logging
import threading
from collections.abc import Callable
from concurrent.futures import ThreadPoolExecutor
from typing import Any

from ..verify.pipeline import Verifier

log = logging.getLogger("cyberverify")


class NotReady(RuntimeError):
    """The request cannot run now. The message is safe to show, `retry_after` is in seconds."""

    def __init__(self, message: str, retry_after: int) -> None:
        super().__init__(message)
        self.retry_after = retry_after


class Engine:
    """Inference runs on a single thread: the models already use every core or the GPU for one claim,
    so parallel requests would only compete for memory. Waiting requests are capped, and callers
    over the cap get an immediate 503 instead of a slow timeout.
    """

    def __init__(self, load: Callable[[], Verifier], max_pending: int) -> None:
        self._load, self._max_pending, self._pending = load, max_pending, 0
        self._executor = ThreadPoolExecutor(max_workers=1, thread_name_prefix="inference")
        self._verifier: Verifier | None = None
        self.state = "loading"

    def start(self) -> None:
        # A daemon thread, so that SIGTERM during a slow first model download still ends the process.
        threading.Thread(target=self._load_models, name="model-loader", daemon=True).start()

    def _load_models(self) -> None:
        try:
            verifier = self._load()
            verifier.verify("Loading the models once makes the first request fast.")
        except Exception:
            log.exception("could not load the models")
            self.state = "failed"
        else:
            self._verifier, self.state = verifier, "ready"
            log.info("models ready")

    async def run(self, work: Callable[[Verifier], Any]) -> Any:
        if self.state == "failed":
            raise NotReady("The models could not be loaded. The server log has the reason.", 60)
        if self._verifier is None:
            raise NotReady("The models are still loading. Try again in a few seconds.", 5)
        if self._pending >= self._max_pending:
            raise NotReady("Too many claims are waiting. Try again shortly.", 3)
        self._pending += 1
        try:
            return await asyncio.get_running_loop().run_in_executor(self._executor, work, self._verifier)
        finally:
            self._pending -= 1

    def stop(self) -> None:
        self._executor.shutdown(wait=True, cancel_futures=True)
