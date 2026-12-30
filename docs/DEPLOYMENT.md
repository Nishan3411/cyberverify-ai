# Deployment

CyberVerify is one process. It serves the site, the API and the models, and keeps its state in one SQLite file.

| Path | Content | Back it up? |
|---|---|---|
| `CYBERVERIFY_DATA_DIR` (`data/`) | Corpus and vector index | No, `python -m cyberverify build` recreates it |
| `CYBERVERIFY_STATE_DIR` (`data/state/`) | Owner token hash, API keys, usage, label reviews | Yes |
| `~/.cache/huggingface` or `HF_HOME` | Models | No |

All settings are environment variables. `.env.example` lists each one with its default.

## Local run

```bash
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/python -m cyberverify build
(cd frontend && npm ci && npm run build)
.venv/bin/python -m cyberverify serve
```

The first start prints an owner token once. To replace it, run `.venv/bin/python -m cyberverify owner-token`.

The server listens on 127.0.0.1 only. On SIGTERM or Ctrl-C it stops accepting requests, finishes running ones for up to
`CYBERVERIFY_SHUTDOWN_SECONDS`, closes the database and exits with status 0. `tests/test_e2e.py` checks this, and that
the owner token, keys, usage and reviews survive a restart.

- `GET /healthz` answers 200 as long as the process runs. The `models` field is `loading`, `ready` or `failed`.
- `GET /readyz` answers 200 once claims can be checked. Use it for load balancers.

## Container

The version before the current interface was built and run on linux/arm64 with three CPU cores: health check, key required, verdicts, and the same key valid after a restart.
The image is about 4 GB, used 2.5 GB of memory, and took 5 to 8 seconds per claim. linux/amd64 has not been tried.

```bash
cp .env.example .env
docker compose up --build
docker compose logs cyberverify | grep "Owner token"
```

The build downloads the pinned sources and models and embeds the corpus on the CPU, so it needs network access and
takes a while. The finished image contains both and is meant to run without network access. It runs as an
unprivileged user on a read-only file system. State is in the named volume `state`. Lines in `.env` override the
defaults, except the host, port, state folder and device, which `docker-compose.yml` sets.

If you publish an image, remember that it contains OWASP text under CC BY-SA 4.0. Keep `NOTICE.md` in it.

## TLS and public access

The server speaks plain HTTP. For access from other computers, put a reverse proxy with TLS in front and keep the port
closed to everyone else. An example for Caddy, which obtains certificates by itself:

```
verify.example.org {
    reverse_proxy 127.0.0.1:7250
}
```

Then set:

```bash
CYBERVERIFY_ALLOWED_HOSTS=verify.example.org
CYBERVERIFY_TRUST_PROXY=1
CYBERVERIFY_SECURE_COOKIES=1
```

`TRUST_PROXY` makes rate limits use the last address in `X-Forwarded-For`, the one your own proxy adds. Without a proxy,
leave it off, or callers could invent addresses to escape the limit. The proxy must pass the original `Host` header,
as Caddy does by default. With nginx, add `proxy_set_header Host $host;`. If something probes the server by IP
address or container name, add that name to the allowed hosts too.

## The public site

`site/` is separate from the app and optional. `npm ci` in both `frontend` and `site`, then `npm run build` in `site`,
writes static files to `site/out`, which any web server or static host can serve. For a path below the domain, such as
GitHub Pages, set `SITE_BASE=/cyberverify-ai` for the build. It has not been deployed so far. After a change of the
corpus, the models or the evaluation, run `.venv/bin/python site/scripts/data.py` first, or the site shows old results.

## Backup and restore

SQLite can be copied safely while the server runs with its own backup command:

```bash
sqlite3 data/state/cyberverify.db ".backup 'cyberverify-backup.db'"
```

To restore, stop the server, delete `cyberverify.db`, `cyberverify.db-wal` and `cyberverify.db-shm` in the state folder,
copy the backup there as `cyberverify.db` and start again. These steps were tried once on a local install. Reviews can also be exported as text with
`python -m cyberverify benchmark export-reviews`.

## Upgrade

1. Back up the state.
2. Update the code, then run `uv pip install --python .venv/bin/python -r requirements.txt` and rebuild the site.
3. Run `python -m cyberverify build`. It only downloads and embeds again if a pinned version changed.
4. Restart, and wait for `/readyz`.

A database written by a newer version is refused instead of being changed. To move to a newer edition of a source, edit
the pin in `cyberverify/config.py`, delete its lines from `sources.lock.json`, build, then run `benchmark compile` and
`evaluate`. Quotes that no longer exist in the new edition are reported by name.

## Before real use

- Have people review the benchmark labels. All of them were written by an AI model, so the accuracy figures and the
  confidence shown with each verdict are preliminary.
- Build and test the container on the target machine, and measure its speed there. The published times come from an
  Apple GPU; a CPU will be slower.
- Set up TLS, backups and log rotation. Logs hold addresses and paths, never claims.
- Decide who gets API keys. There is one owner and no user accounts.
- Rate limits and owner sessions live in the memory of one process. Running several copies would need a shared store.
- Get a security review. None has been done.
