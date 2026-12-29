"""End to end: the real server process, the real models and a small real corpus.

Needs the pinned models. They are downloaded on the first run (about 2 GB) and cached by Hugging Face.
"""

from __future__ import annotations

import os
import re
import shutil
import signal
import socket
import subprocess
import sys
import time

import httpx
import pytest

from cyberverify import config as c

HTTPS_CLAIM = "HTTPS protects a website from being hacked."


def free_port() -> int:
    for port in range(7280, 7300):
        with socket.socket() as s:
            if s.connect_ex(("127.0.0.1", port)):
                return port
    raise RuntimeError("no free port between 7280 and 7299")


class Server:
    """A `python -m cyberverify serve` process with its own data and state folders."""

    def __init__(self, data_dir, log_path) -> None:
        self.port = free_port()
        self.url = f"http://127.0.0.1:{self.port}"
        self.log_path = log_path
        self.log = log_path.open("a")
        env = os.environ | {"CYBERVERIFY_DATA_DIR": str(data_dir), "CYBERVERIFY_STATE_DIR": str(data_dir / "state"), "CYBERVERIFY_PORT": str(self.port)}
        env.pop("CYBERVERIFY_OWNER_TOKEN", None)
        self.process = subprocess.Popen([sys.executable, "-m", "cyberverify", "serve"], cwd=c.ROOT, env=env, stdout=self.log, stderr=self.log)

    def wait(self, path: str, seconds: float) -> None:
        deadline = time.monotonic() + seconds
        while time.monotonic() < deadline:
            if self.process.poll() is not None:
                raise AssertionError(f"server exited early:\n{self.log_path.read_text()[-3000:]}")
            try:
                if httpx.get(self.url + path, timeout=5).status_code == 200:
                    return
            except httpx.TransportError:
                pass
            time.sleep(0.25)
        raise AssertionError(f"{path} was not ready after {seconds} s:\n{self.log_path.read_text()[-3000:]}")

    def terminate(self) -> int:
        """Send SIGTERM, as Docker and systemd do, and return the exit code."""
        self.process.send_signal(signal.SIGTERM)
        try:
            return self.process.wait(30)
        finally:
            self.log.close()


@pytest.fixture(scope="module")
def data_dir(tmp_path_factory):
    folder = tmp_path_factory.mktemp("data")
    for name in ("corpus.jsonl", "corpus_summary.json"):
        shutil.copy(c.ROOT / "data" / "sample" / name, folder / name)
    env = os.environ | {"CYBERVERIFY_DATA_DIR": str(folder)}
    subprocess.run([sys.executable, "-m", "cyberverify", "index"], cwd=c.ROOT, env=env, check=True, timeout=900, capture_output=True)
    return folder


def test_verify_restart_and_shutdown(data_dir, tmp_path):
    log = tmp_path / "server.log"
    server = Server(data_dir, log)
    try:
        server.wait("/healthz", 90)  # answers while the models are still loading
        server.wait("/readyz", 900)
        token = re.search(r"Owner token \(shown once\): (\S+)", log.read_text())[1]
        with httpx.Client(base_url=server.url, timeout=120) as http:
            assert http.post("/api/session", json={"token": token}).status_code == 200
            key = http.post("/api/keys", json={"name": "e2e"}).json()["key"]
            saved = http.put("/api/reviews/CV-0001", json={"reviewer": "e2e", "label": "SUPPORTS"})
            assert saved.status_code == 200

            result = http.post("/v1/verify", json={"claim": HTTPS_CLAIM}, headers={"Authorization": f"Bearer {key}"}).json()
            assert result["verdict"] == "REFUTES"
            top = result["evidence"][0]
            assert top["source"] == "gsa-https"
            assert top["quote"] in top["passage"]
            assert top["url"].startswith("https://")
            unknown = http.post("/api/verify", json={"claim": "The company Acme lost 40 laptops in 2019."}).json()
            assert unknown["verdict"] == "NOT_ENOUGH_INFO"
        assert server.terminate() == 0
        assert "stopped cleanly" in log.read_text()

        # A new process on the same state folder still knows the token, the key, its usage and the review.
        server = Server(data_dir, log)
        server.wait("/readyz", 300)
        assert log.read_text().count("Owner token (shown once)") == 1
        with httpx.Client(base_url=server.url, timeout=120) as http:
            again = http.post("/v1/verify", json={"claim": HTTPS_CLAIM}, headers={"Authorization": f"Bearer {key}"}).json()
            assert (again["verdict"], again["confidence"]) == (result["verdict"], result["confidence"])
            assert http.post("/api/session", json={"token": token}).status_code == 200
            assert http.get("/api/keys").json()["keys"][0]["requests"] == 2
            assert http.get("/api/reviews?reviewer=e2e").json()["agreement"]["reviewed"] == 1
        assert server.terminate() == 0
    finally:
        if server.process.poll() is None:
            server.process.kill()
            server.process.wait()
