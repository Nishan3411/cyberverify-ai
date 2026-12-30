"""The web server: public API under /v1, the site's own endpoints under /api, and the static site."""

import json
import logging
import signal
import sys
from collections.abc import Callable
from contextlib import asynccontextmanager
from pathlib import Path
from typing import Annotated
from urllib.parse import urlsplit

import uvicorn
from fastapi import APIRouter, Depends, FastAPI, HTTPException, Request, Response
from fastapi.exceptions import RequestValidationError
from fastapi.openapi.docs import get_swagger_ui_html
from fastapi.responses import FileResponse, HTMLResponse, JSONResponse
from fastapi.security import HTTPAuthorizationCredentials, HTTPBearer
from starlette.datastructures import MutableHeaders
from starlette.middleware.trustedhost import TrustedHostMiddleware

from .. import __version__
from .. import config as c
from ..evaluation import benchmark, reviews, tracking
from ..verify.aggregate import Calibration
from ..verify.inspect import inspect
from ..verify.pipeline import MAX_CLAIM_CHARS, ClaimError, Verifier, split_claims, validate_claim
from .engine import Engine, NotReady
from .library import Library
from .schemas import (
    ClaimRequest,
    CompareRequest,
    KeyRequest,
    LoginRequest,
    Problem,
    ReviewRequest,
    SearchRequest,
    SearchResponse,
    TextRequest,
    TextResponse,
    VerifyResponse,
)
from .security import BASE_HEADERS, OwnerSessions, RateLimiter, content_security_policy, page_headers
from .settings import Settings
from .store import Store

MAX_BODY_BYTES = 64 * 1024
SESSION_COOKIE = "cyberverify_owner"
LOGIN_ATTEMPTS_PER_MINUTE = 5
REVIEW_PASSAGES = 6
INSPECT_COST = 2  # reads up to 20 passages instead of 5
log = logging.getLogger("cyberverify")

API_DESCRIPTION = """Checks cybersecurity claims against a fixed set of public documents and returns the verdict with
the exact passages behind it.

Send your key as `Authorization: Bearer cv_...`. Every response has `X-RateLimit-Limit` and
`X-RateLimit-Remaining`; a 429 also has `Retry-After`. Checking a text costs one request per claim found.

Verdicts describe what the indexed documents say. They are not security advice."""


class BodyLimit:
    """Rejects large request bodies, including chunked ones that do not announce their size."""

    def __init__(self, app, limit: int) -> None:
        self.app, self.limit = app, limit

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http" or scope["method"] in {"GET", "HEAD"}:  # no route reads a GET body
            return await self.app(scope, receive, send)
        chunks, size, more = [], 0, True
        while more:
            message = await receive()
            if message["type"] == "http.disconnect":
                return None
            size += len(message.get("body", b""))
            if size > self.limit:
                response = JSONResponse({"detail": f"The request body is over {self.limit // 1024} KB."}, 413)
                return await response(scope, receive, send)
            chunks.append(message.get("body", b""))
            more = message.get("more_body", False)
        body, sent = b"".join(chunks), False

        async def replay():
            nonlocal sent
            if sent:
                return await receive()
            sent = True
            return {"type": "http.request", "body": body, "more_body": False}

        return await self.app(scope, replay, send)


class SecurityHeaders:
    """Adds the default headers to every response that has not set its own."""

    def __init__(self, app) -> None:
        self.app = app

    async def __call__(self, scope, receive, send):
        if scope["type"] != "http":
            return await self.app(scope, receive, send)

        async def with_headers(message):
            if message["type"] == "http.response.start":
                headers = MutableHeaders(scope=message)
                for name, value in BASE_HEADERS.items():
                    headers.setdefault(name, value)
                headers.setdefault("Content-Security-Policy", content_security_policy())
                if scope["path"].startswith(("/api/", "/v1/")):
                    headers["Cache-Control"] = "no-store"
            await send(message)

        return await self.app(scope, receive, with_headers)


def _read_json(path: Path) -> dict | None:
    return json.loads(path.read_text()) if path.exists() else None


def _hit(hit) -> dict:
    p = hit.passage
    return {k: p[k] for k in ("source", "title", "section", "text", "url", "version", "license")} | {
        "passage_id": p["id"], "score": round(float(hit.score), 4), "bm25_rank": hit.bm25_rank, "dense_rank": hit.dense_rank,
    }


def model_card() -> dict | None:
    """Names and revisions of the models, or None before the corpus is built."""
    from ..verify.service import model_card as card

    try:
        return card()
    except FileNotFoundError:
        return None


def _default_loader() -> Verifier:
    from ..verify.service import load_verifier

    return load_verifier()


def create_app(settings: Settings | None = None, load: Callable[[], Verifier] = _default_loader) -> FastAPI:
    settings = settings or Settings()
    store = Store(settings.state_dir)
    engine = Engine(load, settings.max_pending)
    limiter, sessions = RateLimiter(), OwnerSessions()

    @asynccontextmanager
    async def lifespan(_: FastAPI):
        token = store.ensure_owner_token(settings.owner_token)
        if token:
            # Printed once and stored only as a hash. `python -m cyberverify owner-token` replaces it.
            print(f"\n  Owner token (shown once): {token}\n  It unlocks API key management and the review page.\n", file=sys.stderr, flush=True)
        engine.start()
        yield
        engine.stop()
        store.close()
        log.info("stopped cleanly")

    app = FastAPI(
        title="CyberVerify AI", version=__version__, description=API_DESCRIPTION, lifespan=lifespan,
        docs_url=None, redoc_url=None, openapi_url="/openapi.json",
    )
    app.state.engine, app.state.store = engine, store

    # --- Cross-cutting behaviour ---

    app.add_middleware(BodyLimit, limit=MAX_BODY_BYTES)
    app.add_middleware(TrustedHostMiddleware, allowed_hosts=list(settings.allowed_hosts))
    app.add_middleware(SecurityHeaders)  # outermost, so refusals by the two above carry the headers too

    @app.exception_handler(ClaimError)
    async def claim_error(_: Request, exc: ClaimError):
        return JSONResponse({"detail": str(exc)}, 422)

    @app.exception_handler(NotReady)
    async def not_ready(_: Request, exc: NotReady):
        return JSONResponse({"detail": str(exc)}, 503, {"Retry-After": str(exc.retry_after)})

    @app.exception_handler(RequestValidationError)
    async def invalid(_: Request, exc: RequestValidationError):
        first = exc.errors()[0]
        field = ".".join(str(part) for part in first["loc"][1:])
        return JSONResponse({"detail": f"{field}: {first['msg']}" if field else first["msg"]}, 422)

    def caller_ip(request: Request) -> str:
        if settings.trust_proxy:
            # The last entry is the one our own proxy appended; earlier ones can be forged by the client.
            forwarded = request.headers.get("x-forwarded-for", "").split(",")[-1].strip()
            if forwarded:
                return forwarded
        return request.client.host if request.client else "unknown"

    def spend(response: Response, caller: str, rate: int, cost: int = 1) -> None:
        allowed, remaining, retry = limiter.take(caller, rate, min(cost, rate))
        limits = {"X-RateLimit-Limit": str(rate), "X-RateLimit-Remaining": str(remaining)}
        if not allowed:
            raise HTTPException(429, f"Rate limit of {rate} requests per minute reached.", limits | {"Retry-After": str(retry)})
        response.headers.update(limits)

    # --- Health ---

    @app.get("/healthz", tags=["health"], summary="The process is alive")
    async def healthz() -> dict:
        return {"status": "ok", "models": engine.state, "version": __version__}

    @app.get("/readyz", tags=["health"], summary="The models are loaded", responses={503: {"model": Problem}})
    async def readyz() -> dict:
        if engine.state != "ready":
            raise NotReady(f"Models: {engine.state}.", 5)
        return {"status": "ready"}

    # --- Work shared by the public API and the site ---

    async def verify_text(text: str, limit: int, charge: Callable[[int], None]) -> dict:
        claims = split_claims(text, limit)
        if not claims:
            raise ClaimError("No checkable statement found. Questions and short fragments are skipped.")
        charge(len(claims))
        return {"results": [await engine.run(lambda v, claim=claim: v.verify(claim)) for claim in claims]}

    async def search(body: SearchRequest) -> dict:
        hits = await engine.run(lambda v: v.retriever.search(body.query, body.k, body.mode))
        return {"query": body.query, "mode": body.mode, "hits": [_hit(h) for h in hits]}

    # --- Public API ---

    bearer = HTTPBearer(auto_error=False, description="An API key created on the API page or with `python -m cyberverify keys create`.")

    def api_key(credentials: Annotated[HTTPAuthorizationCredentials | None, Depends(bearer)]) -> dict:
        key = store.find_key(credentials.credentials) if credentials else None
        if key is None:
            raise HTTPException(401, "Send a valid API key as 'Authorization: Bearer <key>'.", {"WWW-Authenticate": "Bearer"})
        return key

    Key = Annotated[dict, Depends(api_key)]
    problems = {code: {"model": Problem} for code in (401, 422, 429, 503)}
    v1 = APIRouter(prefix="/v1", tags=["verification"], responses=problems)

    @v1.post("/verify", response_model=VerifyResponse, summary="Check one claim")
    async def v1_verify(body: ClaimRequest, key: Key, response: Response):
        claim = validate_claim(body.claim)
        spend(response, f"key:{key['id']}", key["rate_per_minute"])
        store.count_request(key["id"])
        return await engine.run(lambda v: v.verify(claim))

    @v1.post("/verify-text", response_model=TextResponse, summary="Check every claim in a text")
    async def v1_verify_text(body: TextRequest, key: Key, response: Response):
        def charge(claims: int) -> None:
            spend(response, f"key:{key['id']}", key["rate_per_minute"], claims)
            store.count_request(key["id"])

        return await verify_text(body.text, body.max_claims, charge)

    @v1.post("/search", response_model=SearchResponse, summary="Search the knowledge base")
    async def v1_search(body: SearchRequest, key: Key, response: Response):
        spend(response, f"key:{key['id']}", key["rate_per_minute"])
        store.count_request(key["id"])
        return await search(body)

    app.include_router(v1)

    # --- The site's own endpoints ---

    def same_origin(request: Request) -> None:
        """Blocks other sites from using a visitor's browser against this server (CSRF)."""
        origin = request.headers.get("origin")
        if request.method in {"GET", "HEAD"}:
            return
        if request.headers.get("sec-fetch-site", "same-origin") != "same-origin" or (
            origin is not None and urlsplit(origin).netloc != request.headers.get("host")
        ):
            raise HTTPException(403, "Cross-site requests are not accepted here. Use the /v1 API with a key.")

    def owner(request: Request) -> None:
        if not sessions.valid(request.cookies.get(SESSION_COOKIE)):
            raise HTTPException(401, "Sign in with the owner token first.")

    site = APIRouter(prefix="/api", include_in_schema=False, dependencies=[Depends(same_origin)])

    @site.post("/verify")
    async def site_verify(body: ClaimRequest, request: Request, response: Response):
        claim = validate_claim(body.claim)
        spend(response, f"ip:{caller_ip(request)}", settings.web_rate)
        return await engine.run(lambda v: v.verify(claim))

    @site.post("/verify-text")
    async def site_verify_text(body: TextRequest, request: Request, response: Response):
        return await verify_text(
            body.text, body.max_claims, lambda n: spend(response, f"ip:{caller_ip(request)}", settings.web_rate, n)
        )

    @site.post("/search")
    async def site_search(body: SearchRequest, request: Request, response: Response):
        spend(response, f"ip:{caller_ip(request)}", settings.web_rate)
        return await search(body)

    def fitted() -> dict[str, Calibration]:
        report = _read_json(c.ARTIFACTS_DIR / "evaluation.json") or {}
        return {mode: Calibration(float(v["abstain"]), float(v["temperature"])) for mode, v in report.get("fitted", {}).items()}

    @site.post("/inspect")
    async def site_inspect(body: ClaimRequest, request: Request, response: Response):
        """All candidates behind one verdict, and what each search mode would have decided."""
        claim = validate_claim(body.claim)
        spend(response, f"ip:{caller_ip(request)}", settings.web_rate, INSPECT_COST)
        return await engine.run(lambda v: inspect(v, claim, fitted()))

    shelf: dict[str, Library] = {}

    def library(v: Verifier) -> Library:
        # Built on first use. The engine runs one job at a time, so this cannot race.
        if "library" not in shelf:
            shelf["library"] = Library(v.retriever)
        return shelf["library"]

    @site.get("/documents")
    async def documents():
        return {"documents": await engine.run(lambda v: library(v).catalogue)}

    @site.get("/documents/{doc_id:path}")
    async def document(doc_id: str):
        found = await engine.run(lambda v: library(v).document(doc_id))
        if found is None:
            raise HTTPException(404, "No document with that id.")
        return found

    @site.get("/graph")
    async def graph():
        return await engine.run(lambda v: library(v).graph)

    @site.post("/compare")
    async def compare(body: CompareRequest):
        found = await engine.run(lambda v: library(v).compare(body.left, body.right))
        if found is None:
            raise HTTPException(404, "Choose two different documents from the library.")
        return found

    @site.get("/benchmark")
    def benchmark_claims():
        """Every claim with its AI-written label and, for held-out claims, the recorded verdict."""
        predictions = (_read_json(c.ARTIFACTS_DIR / "evaluation.json") or {}).get("predictions", {})
        keep = ("id", "claim", "label", "group", "kind", "split", "rationale", "evidence", "human_verified")
        return {"claims": [{k: r[k] for k in keep} | {"prediction": predictions.get(r["id"])} for r in benchmark.load()]}

    @site.get("/about")
    async def about():
        return {
            "version": __version__, "state": engine.state, "models": model_card(), "limits": {"web_rate": settings.web_rate, "claim_characters": MAX_CLAIM_CHARS, "text_claims": 8},
        }

    @site.get("/corpus")
    def corpus():
        summary = _read_json(c.CORPUS_SUMMARY_PATH)
        if summary is None:
            raise HTTPException(404, "The corpus has not been built yet. Run `python -m cyberverify build`.")
        return summary

    @site.get("/evaluation")
    def evaluation():
        report = _read_json(c.ARTIFACTS_DIR / "evaluation.json")
        if report is None:
            raise HTTPException(404, "No evaluation has been run yet. Run `python -m cyberverify evaluate`.")
        return report | {
            "model_selection": _read_json(c.ARTIFACTS_DIR / "model_selection.json"),
            "human_review": _agreement(report),
            "runs": tracking.list_runs(),
        }

    def _agreement(report: dict | None) -> dict:
        return reviews.agreement(store.reviews(), benchmark.load(), (report or {}).get("predictions", {}))

    @site.get("/session")
    def session(request: Request):
        return {"owner": sessions.valid(request.cookies.get(SESSION_COOKIE))}

    @site.post("/session")
    def login(body: LoginRequest, request: Request, response: Response):
        spend(response, f"login:{caller_ip(request)}", LOGIN_ATTEMPTS_PER_MINUTE)
        if not store.check_owner_token(body.token.strip()):
            raise HTTPException(401, "That is not the owner token.")
        response.set_cookie(
            SESSION_COOKIE, sessions.create(), httponly=True, samesite="strict", secure=settings.secure_cookies, max_age=8 * 3600
        )
        return {"owner": True}

    @site.delete("/session")
    def logout(request: Request, response: Response):
        sessions.revoke(request.cookies.get(SESSION_COOKIE))
        response.delete_cookie(SESSION_COOKIE)
        return {"owner": False}

    private = APIRouter(dependencies=[Depends(owner)])

    @private.get("/keys")
    def keys():
        return {"keys": store.list_keys(), "default_rate": settings.key_rate}

    @private.post("/keys", status_code=201)
    def create_key(body: KeyRequest):
        return store.create_key(body.name, body.rate_per_minute or settings.key_rate)

    @private.delete("/keys/{key_id}")
    def revoke_key(key_id: int):
        if not store.revoke_key(key_id):
            raise HTTPException(404, "No active key with that id.")
        return {"revoked": key_id}

    @private.get("/reviews")
    def review_list(reviewer: str = ""):
        """The work list. Labels stay hidden for claims this reviewer has not answered."""
        records = benchmark.load()
        done = {r["claim_id"]: r for r, _ in reviews.current(store.reviews(reviewer=reviewer), records)}
        return {
            "claims": [
                {"id": r["id"], "claim": r["claim"], "split": r["split"], "label": done[r["id"]]["label"] if r["id"] in done else None}
                for r in records
            ],
            "agreement": _agreement(_read_json(c.ARTIFACTS_DIR / "evaluation.json")),
        }

    def _claim(claim_id: str) -> dict:
        for record in benchmark.load():
            if record["id"] == claim_id:
                return record
        raise HTTPException(404, "No claim with that id.")

    def _reveal(record: dict, review: dict) -> dict:
        return {"review": review, "proposed_label": record["label"], "rationale": record["rationale"], "cited": record["evidence"]}

    @private.get("/reviews/{claim_id}")
    async def review_item(claim_id: str, reviewer: str = ""):
        """One claim with passages to judge it by, always the same number.

        Cited and retrieved passages are mixed and sorted by ID. Showing only cited passages would give
        the answer away, because claims labelled NOT_ENOUGH_INFO cite none.
        """
        record = _claim(claim_id)

        def passages(v: Verifier) -> list[dict]:
            cited = {e["passage_id"] for e in record["evidence"]}
            chosen = {p["id"]: p for p in v.retriever.passages if p["id"] in cited} if cited else {}
            for hit in v.retriever.search(record["claim"], REVIEW_PASSAGES):
                if len(chosen) < REVIEW_PASSAGES:
                    chosen.setdefault(hit.passage["id"], hit.passage)
            return [{k: p[k] for k in ("id", "source", "title", "section", "text", "url")} for _, p in sorted(chosen.items())]

        done = reviews.current(store.reviews(claim_id, reviewer), [record])
        return {
            "id": record["id"], "claim": record["claim"], "passages": await engine.run(passages),
            "revealed": _reveal(record, done[0][0]) if done else None,
        }

    @private.put("/reviews/{claim_id}")
    def save_review(claim_id: str, body: ReviewRequest):
        record = _claim(claim_id)
        return _reveal(record, store.save_review(record, body.reviewer, body.label, body.evidence_ok, body.note))

    site.include_router(private)
    app.include_router(site)

    # --- Pages ---

    @app.get("/docs", include_in_schema=False)
    def docs():
        page = get_swagger_ui_html(
            openapi_url="/openapi.json", title="CyberVerify API reference", swagger_js_url="/swagger/swagger-ui-bundle.js",
            swagger_css_url="/swagger/swagger-ui.css", swagger_favicon_url="/icon.svg",
        )
        return HTMLResponse(page.body, headers={"Content-Security-Policy": content_security_policy(bytes(page.body))})

    web = settings.web_dir.resolve()

    @app.api_route("/{path:path}", methods=["GET", "HEAD"], include_in_schema=False)
    def page(path: str):
        if path.startswith(("api/", "v1/")):
            raise HTTPException(404, "No such endpoint.")
        if not (web / "index.html").exists():
            return HTMLResponse("<h1>CyberVerify AI</h1><p>The API is running. Build the site with <code>npm ci && npm run build</code> in <code>frontend/</code>.</p>", 503)
        target = (web / path).resolve()
        if target.is_dir():
            target /= "index.html"
        if not target.is_relative_to(web) or not target.is_file():
            return FileResponse(web / "404.html", 404, headers=page_headers(web / "404.html"))
        if target.suffix == ".html":
            return FileResponse(target, headers=page_headers(target))
        immutable = path.startswith("_next/static/")
        return FileResponse(target, headers={"Cache-Control": "public, max-age=31536000, immutable" if immutable else "no-cache"})

    return app


def serve() -> None:
    settings = Settings()
    logging.basicConfig(level=logging.INFO, format="%(asctime)s %(levelname)s %(name)s: %(message)s")
    for noisy in ("httpx", "sentence_transformers"):
        logging.getLogger(noisy).setLevel(logging.WARNING)
    app = create_app(settings)
    print(f"CyberVerify AI on http://{settings.host}:{settings.port}", file=sys.stderr, flush=True)
    # uvicorn shuts down gracefully, then raises the signal again for the previous handler. Without this
    # one the process would die from the signal and look like a crash to Docker or systemd.
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    uvicorn.run(
        app, host=settings.host, port=settings.port, log_level="info", server_header=False,
        timeout_graceful_shutdown=settings.shutdown_seconds, proxy_headers=False,
    )
