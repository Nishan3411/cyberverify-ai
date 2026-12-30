# syntax=docker/dockerfile:1
# Built and run once with Docker 29.5 on linux/arm64 (Colima), 30 December 2026, before the interface was redesigned. About 4 GB; most of the build is embedding the corpus.
# See docs/DEPLOYMENT.md. The finished image holds the models and the knowledge base, so it runs offline.

FROM node:26.15.1-bookworm-slim@sha256:91800df00693b328158b9ed5ed77eb28d63afdba500fed37789eed57dc17e214 AS site
WORKDIR /site
COPY frontend/package.json frontend/package-lock.json frontend/.npmrc ./
RUN npm ci
COPY frontend/ ./
RUN npm run build

FROM python:3.12.16-slim-bookworm@sha256:632b142d1919e68b62ff253ce73cec78dc0ea7ae7809f096f50e36311ac3d0b2 AS base
ENV PYTHONDONTWRITEBYTECODE=1 PYTHONUNBUFFERED=1 PIP_NO_CACHE_DIR=1 HF_HOME=/opt/models CYBERVERIFY_DATA_DIR=/opt/knowledge
WORKDIR /app
COPY requirements.txt ./
# The CPU build of torch first: the default Linux wheel adds several GB of CUDA libraries.
RUN pip install --index-url https://download.pytorch.org/whl/cpu "$(grep '^torch==' requirements.txt | cut -d' ' -f1)" \
 && pip install -r requirements.txt

# Downloads the pinned sources and models, checks their hashes and embeds the corpus.
FROM base AS knowledge
COPY sources.lock.json ./
COPY cyberverify/ cyberverify/
RUN python -m cyberverify build && rm -rf /opt/knowledge/raw

FROM base
RUN useradd --uid 10001 --no-create-home --shell /usr/sbin/nologin cyberverify \
 && install -d -o cyberverify -g cyberverify -m 700 /state
COPY --from=knowledge /opt/models /opt/models
COPY --from=knowledge /opt/knowledge /opt/knowledge
COPY --from=site /site/out frontend/out
COPY sources.lock.json LICENSE NOTICE.md ./
COPY artifacts/ artifacts/
COPY benchmark/ benchmark/
COPY cyberverify/ cyberverify/
# 0.0.0.0 is only right inside a container, where the published port decides who can connect.
ENV CYBERVERIFY_HOST=0.0.0.0 CYBERVERIFY_PORT=7250 CYBERVERIFY_STATE_DIR=/state HF_HUB_OFFLINE=1
USER cyberverify
VOLUME /state
EXPOSE 7250
HEALTHCHECK --interval=30s --timeout=5s --start-period=60s --retries=3 \
  CMD ["python", "-c", "import urllib.request as u; u.urlopen('http://127.0.0.1:7250/healthz', timeout=4)"]
CMD ["python", "-m", "cyberverify", "serve"]
