"""The HTTP layer with fake models: access rules, limits, headers and error messages."""

import threading
import time

import pytest
from fastapi.testclient import TestClient

from cyberverify.api.app import create_app
from cyberverify.api.security import OwnerSessions, RateLimiter, content_security_policy
from cyberverify.api.settings import Settings
from cyberverify.api.store import Store
from cyberverify.evaluation import benchmark

CLAIM = {"claim": "MD5 and SHA-1 are used to store passwords."}
OWNER = "owner-token-for-tests"


def wait_ready(client) -> None:
    for _ in range(100):
        if client.get("/readyz").status_code == 200:
            return
        time.sleep(0.02)
    raise AssertionError("models never became ready")


@pytest.fixture
def web(tmp_path):
    root = tmp_path / "web"
    (root / "_next/static").mkdir(parents=True)
    (root / "evaluation").mkdir()
    (root / "index.html").write_text("<script>boot()</script><h1>home</h1>")
    (root / "evaluation/index.html").write_text("<h1>evaluation</h1>")
    (root / "404.html").write_text("<h1>missing</h1>")
    (root / "_next/static/a.js").write_text("1")
    (tmp_path / "secret.txt").write_text("outside")
    return root


@pytest.fixture
def start(tmp_path, web, make_verifier):
    clients = []

    def go(load=None, **overrides) -> TestClient:
        settings = Settings(**({"state_dir": tmp_path / "state", "web_dir": web, "owner_token": OWNER, "allowed_hosts": ("testserver",)} | overrides))
        verifier = make_verifier({"must not be used": (0.01, 0.97, 0.02)})
        client = TestClient(create_app(settings, load or (lambda: verifier)))
        client.__enter__()
        clients.append(client)
        return client

    yield go
    for client in clients:
        client.__exit__(None, None, None)


@pytest.fixture
def client(start):
    client = start()
    wait_ready(client)
    return client


@pytest.fixture
def owner(client):
    assert client.post("/api/session", json={"token": OWNER}).status_code == 200
    return client


def test_health_reports_loading_and_requests_get_503_until_ready(start, make_verifier):
    gate = threading.Event()

    def slow():
        gate.wait(5)
        return make_verifier({})

    client = start(slow)
    assert client.get("/healthz").json()["models"] == "loading"
    assert client.get("/readyz").status_code == 503
    response = client.post("/api/verify", json=CLAIM)
    assert (response.status_code, response.headers["retry-after"]) == (503, "5")
    gate.set()
    wait_ready(client)
    assert client.post("/api/verify", json=CLAIM).status_code == 200


def test_failed_model_load_keeps_the_process_up_and_says_so(start):
    def broken():
        raise RuntimeError("secret path /x")

    client = start(broken)
    for _ in range(100):
        if client.get("/healthz").json()["models"] == "failed":
            break
        time.sleep(0.02)
    response = client.post("/api/verify", json=CLAIM)
    assert response.status_code == 503
    assert "secret path" not in response.text


def test_public_api_needs_a_live_key_and_counts_requests(owner):
    assert owner.post("/v1/verify", json=CLAIM).status_code == 401
    key = owner.post("/api/keys", json={"name": "ci"}).json()
    headers = {"Authorization": f"Bearer {key['key']}"}
    response = owner.post("/v1/verify", json=CLAIM, headers=headers)
    assert response.json()["verdict"] == "REFUTES"
    assert response.headers["x-ratelimit-limit"] == "30"
    assert response.headers["cache-control"] == "no-store"
    listed = owner.get("/api/keys").json()["keys"][0]
    assert listed["requests"] == 1
    assert key["key"] not in str(listed)
    assert owner.delete(f"/api/keys/{key['id']}").status_code == 200
    assert owner.post("/v1/verify", json=CLAIM, headers=headers).status_code == 401
    assert owner.delete(f"/api/keys/{key['id']}").status_code == 404


def test_rate_limit_applies_per_key_and_a_text_costs_one_request_per_claim(owner):
    key = owner.post("/api/keys", json={"name": "small", "rate_per_minute": 3}).json()
    headers = {"Authorization": f"Bearer {key['key']}"}
    text = {"text": "MD5 is broken for passwords. Argon2id is a good choice here."}
    response = owner.post("/v1/verify-text", json=text, headers=headers)
    assert len(response.json()["results"]) == 2
    assert response.headers["x-ratelimit-remaining"] == "1"
    assert owner.post("/v1/search", json={"query": "sql injection"}, headers=headers).json()["hits"][0]["passage_id"] == "cwe:89#001"
    limited = owner.post("/v1/verify", json=CLAIM, headers=headers)
    assert limited.status_code == 429
    assert int(limited.headers["retry-after"]) >= 1


def test_web_limit_is_per_address(start):
    client = start(web_rate=2, trust_proxy=True)
    wait_ready(client)

    def post(forwarded):
        return client.post("/api/search", json={"query": "sql injection"}, headers={"X-Forwarded-For": forwarded}).status_code

    # Only the last entry comes from our proxy; a forged first entry must not buy a new bucket.
    assert [post("1.1.1.1, 9.9.9.9"), post("2.2.2.2, 9.9.9.9"), post("3.3.3.3, 9.9.9.9"), post("8.8.8.8")] == [200, 200, 429, 200]


@pytest.mark.parametrize(
    ("body", "message"),
    [({"claim": "Is MD5 safe to use?"}, "question"), ({"claim": "short"}, "full sentence"), ({"claim": "x" * 2001}, "claim"), ({}, "claim"), ({**CLAIM, "extra": 1}, "extra")],
)
def test_bad_input_gets_a_readable_message(client, body, message):
    response = client.post("/api/verify", json=body)
    assert response.status_code == 422
    assert message in response.json()["detail"]


def test_large_bodies_are_refused_even_without_a_length(client):
    assert client.post("/api/verify", content=b"x" * 70_000).status_code == 413
    assert client.post("/api/verify", content=(b"x" * 1000 for _ in range(70))).status_code == 413


def test_private_endpoints_need_the_owner(client):
    for method, path in [("GET", "/api/keys"), ("POST", "/api/keys"), ("DELETE", "/api/keys/1"), ("GET", "/api/reviews"), ("GET", "/api/reviews/CV-0001"), ("PUT", "/api/reviews/CV-0001")]:
        assert client.request(method, path, json={} if method in {"POST", "PUT"} else None).status_code == 401, path


def test_login_is_limited_and_cookie_is_locked_down(client):
    good = client.post("/api/session", json={"token": OWNER})
    cookie = good.headers["set-cookie"].lower()
    assert "httponly" in cookie and "samesite=strict" in cookie
    assert client.get("/api/session").json() == {"owner": True}
    client.delete("/api/session")
    assert client.get("/api/session").json() == {"owner": False}
    assert [client.post("/api/session", json={"token": "no"}).status_code for _ in range(5)] == [401, 401, 401, 401, 429]


def test_cross_site_requests_and_unknown_hosts_are_refused(client):
    assert client.post("/api/verify", json=CLAIM, headers={"Origin": "https://evil.example"}).status_code == 403
    assert client.post("/api/verify", json=CLAIM, headers={"Sec-Fetch-Site": "cross-site"}).status_code == 403
    assert client.post("/api/verify", json=CLAIM, headers={"Origin": "http://testserver"}).status_code == 200
    refused = client.get("/healthz", headers={"Host": "evil.example"})
    assert refused.status_code == 400
    assert refused.headers["x-frame-options"] == "DENY"


def test_full_queue_answers_at_once(start, make_verifier):
    release = threading.Event()
    verifier = make_verifier({})
    client = start(lambda: verifier, max_pending=1)
    wait_ready(client)
    search = verifier.retriever.search
    verifier.retriever.search = lambda *a, **k: (release.wait(5), search(*a, **k))[1]
    first = threading.Thread(target=lambda: client.post("/api/verify", json=CLAIM))
    first.start()
    time.sleep(0.2)
    started = time.perf_counter()
    response = client.post("/api/verify", json=CLAIM)
    elapsed = time.perf_counter() - started
    release.set()
    first.join()
    assert response.status_code == 503
    assert elapsed < 1


def test_review_hides_the_label_until_the_reviewer_answers(owner):
    record = next(r for r in benchmark.load() if r["label"] == "NOT_ENOUGH_INFO")
    item = owner.get(f"/api/reviews/{record['id']}?reviewer=sam").json()
    assert item["revealed"] is None
    assert record["rationale"] not in str(item)
    assert "NOT_ENOUGH_INFO" not in owner.get("/api/reviews?reviewer=sam").text
    saved = owner.put(f"/api/reviews/{record['id']}", json={"reviewer": "sam", "label": "REFUTES", "note": "n"}).json()
    assert saved["proposed_label"] == "NOT_ENOUGH_INFO"
    listing = owner.get("/api/reviews?reviewer=sam").json()
    assert listing["agreement"]["reviewed"] == 1
    assert listing["agreement"]["agreement"] == 0
    assert owner.get(f"/api/reviews/{record['id']}?reviewer=kim").json()["revealed"] is None
    assert owner.get("/api/reviews/CV-9999").status_code == 404


def test_the_workspace_reads_documents_and_the_benchmark(client):
    documents = client.get("/api/documents").json()["documents"]
    assert {"id", "source", "title", "topic", "passages"} == set(documents[0])
    assert client.get(f"/api/documents/{documents[0]['id']}").json()["text"]
    assert client.get("/api/documents/owasp:Nothing").status_code == 404
    assert len(client.get("/api/graph").json()["documents"]) == len(documents)
    pair = {"left": documents[0]["id"], "right": documents[1]["id"]}
    assert client.post("/api/compare", json=pair).status_code == 200
    assert client.post("/api/compare", json=pair | {"right": pair["left"]}).status_code == 404
    claims = client.get("/api/benchmark").json()["claims"]
    assert len(claims) == len(benchmark.load()) and not any(c["human_verified"] for c in claims)
    assert client.get("/api/about").json()["limits"]["claim_characters"] == 400


def test_an_inspection_costs_two_requests(start):
    client = start(web_rate=5)
    wait_ready(client)
    assert client.post("/api/inspect", json=CLAIM).headers["x-ratelimit-remaining"] == "3"
    assert client.post("/api/inspect", json={"claim": "Is it safe?"}).status_code == 422


def test_pages_carry_a_strict_policy_and_stay_inside_the_web_folder(client):
    home = client.get("/")
    policy = home.headers["content-security-policy"]
    assert "'sha256-" in policy
    assert "unsafe-inline" not in policy.split("style-src")[0]
    assert "evaluation" in client.get("/evaluation/").text
    assert "immutable" in client.get("/_next/static/a.js").headers["cache-control"]
    for path in ("/nothing", "/..%2fsecret.txt", "/%2e%2e/secret.txt"):
        response = client.get(path)
        assert response.status_code == 404
        assert "outside" not in response.text
    assert client.get("/api/nothing").status_code == 404


def test_api_reference_is_self_hosted_and_lists_only_public_routes(client):
    page = client.get("/docs")
    assert "/swagger/swagger-ui-bundle.js" in page.text
    assert "cdn" not in page.text
    paths = client.get("/openapi.json").json()["paths"]
    assert set(paths) == {"/healthz", "/readyz", "/v1/verify", "/v1/verify-text", "/v1/search"}


# --- Building blocks ---


def test_rate_limiter_refills_and_forgets_idle_callers():
    clock = [0.0]
    limiter = RateLimiter(clock=lambda: clock[0], max_callers=2)
    assert [limiter.take("a", 2)[0] for _ in range(3)] == [True, True, False]
    clock[0] = 30
    assert limiter.take("a", 2)[0] is True
    limiter.take("b", 2)
    limiter.take("c", 2)
    assert len(limiter._buckets) == 2


def test_sessions_expire():
    clock = [0.0]
    sessions = OwnerSessions(lifetime=10, clock=lambda: clock[0])
    session = sessions.create()
    assert sessions.valid(session)
    clock[0] = 11
    assert not sessions.valid(session)
    assert not sessions.valid(None)


def test_policy_hashes_inline_scripts_only():
    policy = content_security_policy(b'<script src="/a.js"></script><script>x()</script>')
    assert policy.count("sha256-") == 1


def test_store_survives_reopening_and_never_keeps_secrets(tmp_path):
    store = Store(tmp_path)
    token = store.ensure_owner_token(None)
    key = store.create_key("k", 5)["key"]
    store.count_request(1)
    store.close()
    raw = b"".join(p.read_bytes() for p in tmp_path.iterdir())
    assert token.encode() not in raw
    assert key.encode() not in raw
    again = Store(tmp_path)
    assert again.ensure_owner_token(None) is None
    assert again.check_owner_token(token)
    assert not again.check_owner_token("wrong")
    assert again.find_key(key)["rate_per_minute"] == 5
    assert again.list_keys()[0]["requests"] == 1
    assert (tmp_path / "cyberverify.db").stat().st_mode & 0o077 == 0


def test_settings_reject_bad_numbers(monkeypatch):
    monkeypatch.setenv("CYBERVERIFY_PORT", "lots")
    with pytest.raises(SystemExit, match="whole number"):
        Settings()
    monkeypatch.setenv("CYBERVERIFY_PORT", "70000")
    with pytest.raises(SystemExit, match="between"):
        Settings()
