# Architecture

This document explains how a claim becomes a verdict, why each part is built the way it is, and what was tried and
dropped. It doubles as preparation for talking about the project.

## The path of one claim

```mermaid
flowchart LR
    C[Claim] --> V[Validate]
    V --> B[BM25, top 50]
    V --> D[Dense search, top 50]
    B --> F[Rank fusion]
    D --> F
    F -->|30 passages| R[Cross-encoder reranker]
    R -->|5 passages| N[NLI on each passage]
    N --> A[Aggregate, abstain, calibrate]
    A --> X[Verdict, quotes, links]
```

| Step | Module | Notes |
|---|---|---|
| Input checks | `verify/pipeline.py` | 12 to 400 characters, a statement, not a question |
| Lexical search | `retrieval/bm25.py` | Own Okapi BM25 with postings computed at build time, checked against `rank-bm25` |
| Semantic search | `retrieval/vector_index.py`, `models.py` | `bge-small-en-v1.5`, exact cosine search |
| Fusion | `retrieval/hybrid.py` | Reciprocal rank fusion, k = 60 |
| Reranking | `retrieval/models.py` | MiniLM cross-encoder reads claim and passage together |
| Reading | `verify/nli.py` | DeBERTa-v3-large predicts entailment, contradiction or neutral for each passage |
| Decision | `verify/aggregate.py` | Two parameters, both fitted on the development split |
| Explanation | `verify/pipeline.py` | A fixed sentence pattern around verbatim quotes |

## Knowledge base

Six sources are pinned to a commit or release. `sources.lock.json` holds the SHA-256 of all 168 files, so a changed
file stops the build. Two builds of the same version produce the same corpus, byte for byte.

Each format has its own parser: Markdown, HTML, OSCAL JSON and CWE XML. All of them produce the same thing, a document
with sections, a heading path, a citation link and a list of blocks. Blocks are then packed into passages of about 900
characters that never cross a section.

Two details matter more than they look:

- **Code blocks are dropped.** Security guides show vulnerable code on purpose. Out of context it reads as advice.
- **List items keep their lead-in.** "MD5" in a list under "Avoid the following algorithms:" means the opposite of "MD5"
  alone. When a long list is split, each part repeats the lead-in, and an item is scored together with it when the
  sentence to highlight is chosen. The quote shown to the user stays verbatim.

## From scores to a verdict

For every retrieved passage the NLI model gives a probability that it entails the claim and one that it contradicts it. The
reranker says how relevant the passage is. Then:

```
support = max over passages of  sigmoid(relevance) * P(entails)
refute  = max over passages of  sigmoid(relevance) * P(contradicts)
abstain = a constant
probabilities = softmax(log(support, refute, abstain) / temperature)
```

- **Relevance as a weight.** NLI models are confident about unrelated text. Without the weight, any off-topic passage
  with a strange sentence could decide.
- **Abstention as a third score.** "Not enough evidence" is not a separate model. It wins when neither side reaches the
  constant.
- **Temperature only changes confidence.** It cannot change which score is largest, so accuracy and calibration can be
  fixed separately.
- **Highlighting is separate from deciding.** The verdict uses whole passages. Their sentences are scored in a second pass
  only to choose which one to highlight.
- **Conflicts are shown.** When both sides are strong and nearly tied, the site leads with "The sources conflict" and
  shows the best passage of each side.

## Design decisions

**Why not a large language model?** The task needs a label, a probability and a quote that is guaranteed to exist. A
classifier over retrieved text gives all three, runs on a laptop and cannot invent a citation. The price is weaker
reasoning over several passages.

**Why hybrid retrieval?** BM25 finds exact terms such as `includeSubDomains` or `CWE-89`. Dense search finds
paraphrases. Their scores have no common scale, so ranks are fused instead of scores. The ablation in
[EVALUATION.md](EVALUATION.md) shows what each stage adds.

**Why exact vector search?** 9,689 vectors of 384 numbers take 15 MB, and a query is one matrix product. An approximate
index would add settings and lose recall. `VectorIndex` is a small interface, so another store can replace it. No other
adapter is included, because none has been tested here.

**Why SQLite and one process?** The state is small: keys, usage counts and reviews. One file is easy to back up. The
limit is that rate limits and sessions live in memory, so a second process would need a shared store.

**Why one inference thread?** A single claim already uses the whole GPU or all CPU cores. Parallel requests would only
raise memory use. Waiting requests are capped, and a caller over the cap gets a 503 with `Retry-After` at once.

**Why JSON files instead of MLflow?** Each evaluation writes one file to `artifacts/runs/` with its parameters, data
hashes, metrics, commit and library versions. That is what is needed to compare a handful of runs, without a server.

## Web and API

FastAPI serves three things from one port: `/v1` for API keys, `/api` for the site itself, and the static Next.js
export. Models load in a background thread, so `/healthz` answers at once and `/readyz` turns green later.

Security measures and where they live:

| Risk | Measure |
|---|---|
| Stolen database | API keys and the owner token are stored as SHA-256 of 256-bit and 192-bit random values. Slow hashing protects guessable passwords; these cannot be guessed. |
| Script injection | A content security policy lists the hash of every inline script of the exact page. React escapes all text. |
| Cross-site requests | `SameSite=Strict` cookie, plus `Origin` and `Sec-Fetch-Site` checks on every `/api` write |
| DNS rebinding | Only configured host names are answered |
| Overload | 64 KB body limit, length limits, token buckets per key and address, bounded queue |
| Malicious model files | Only pinned `safetensors` files are fetched, so nothing is unpickled |
| Malicious downloads | HTTPS only, size caps, checksums, archives read in memory without extracting |

An owner token chosen by hand through `CYBERVERIFY_OWNER_TOKEN` should be long and random, because it is hashed the same
fast way.

### What only the app uses

| Endpoint | Module | Notes |
|---|---|---|
| `POST /api/inspect` | `verify/inspect.py` | Repeats the steps of a check and keeps what `verify` throws away: both ranks, reranker scores, and the verdict of each search mode with its own fitted threshold. A test confirms that the last mode gives the same verdict as `verify`. |
| `GET /api/documents`, `/api/documents/{id}` | `api/library.py` | Catalogue and full text of each document, with its nearest neighbours |
| `GET /api/graph` | `api/library.py` | Links from explicit CWE mentions and from similar text. Similarity is the cosine of the mean passage vectors. |
| `POST /api/compare` | `api/library.py` | Pairs passages of two documents by similarity. It does not judge whether they agree. |
| `GET /api/benchmark`, `/api/about` | `api/app.py` | Claims with recorded predictions, and versions |

`api/shelves.py` gives finer topic names to the 702 documents that the corpus rules leave as "General security". Only the
library uses it. The corpus and its checksum are unchanged.

A text is split into statements by `split_claims`. In a text with several lines, a short line without a full stop is
taken for a heading and skipped, because "Our new password rules" would otherwise get a verdict.

The app keeps history and projects in the browser's local storage. The server never stores a claim.

## Public site

`site/` is a separate static export without a server. `site/scripts/data.py` runs the real engine once and records the
corpus layout, one claim with every intermediate step, 49 results and the evaluation. The components that draw a result
and the evaluation are imported from `frontend/`, so both show the same thing.

## Browser extension

The extension asks for the context menu, the side panel and its own storage. It cannot read pages: Chrome hands it only
the text the user selected and clicked on. The panel sends that text to the configured server with an API key. Plain HTTP
is accepted only for this computer. Results are built from text nodes, and only `https:` links become clickable.

## Tried and dropped

- **A rule for absolute claims.** "HTTPS guarantees that a website is trustworthy" should be refuted, and one
  counterexample logically refutes any "always". So support was multiplied by `1 - refute` for such claims. It fixed that
  one example. On 24 new absolute claims written to test it, accuracy fell from 95.8% to 75.0%, because noisy
  contradictions overturned true claims. The rule was removed. The record is in
  `artifacts/rejected_counterexample_rule.json`.
- **Three-sentence windows with the base model.** This was the first complete system. It did well on the benchmark, but
  using it showed false conflicts: "Parameterized queries prevent SQL injection" came out nearly tied, because one
  sentence out of context looked like a contradiction. The large model reading whole passages did better on the
  development split at about the same cost, since it scores far fewer pairs.
- **Sums and power means instead of the maximum.** Sixteen combinations were compared on the development split with the
  base model. The best cross-validated loss was 0.374 against 0.391, with lower accuracy, so the simpler maximum stayed.

## Questions worth being ready for

1. *How do you know the benchmark is not trivial?* A classifier that sees only the claim text scores well below the
   system, and a baseline is reported next to every result.
2. *Did you tune on the test set?* No parameter was fitted on it. It was scored more than once during development, and
   [EVALUATION.md](EVALUATION.md) lists each time and why.
3. *What is the weakest part?* The NLI step. When it reads the correct passage it still makes mistakes, and it reports
   contradictions that are not there. The fix is a stronger model or training data from this domain.
4. *What would change at a million passages?* An approximate vector index, BM25 in a search engine, a shared store for
   limits and sessions, and separate inference workers.
5. *Who checked the labels?* Nobody yet. They were written by an AI model. The review page exists to fix that.
