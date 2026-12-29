"""Command line: `python -m cyberverify <command>`."""

from __future__ import annotations

import argparse
import json
import sys

from . import config as c


def _build(args: argparse.Namespace) -> None:
    from .corpus import build

    print("Checking pinned sources ...")
    print(f"  {build.fetch_sources()} files downloaded, checksums match sources.lock.json")
    summary = build.write_corpus(build.to_passages(build.load_documents()))
    for source in summary["sources"]:
        print(f"  {source['name']:<32} {source['documents']:>5} documents {source['passages']:>6} passages")
    print(f"Corpus: {summary['passages']} passages, sha256 {summary['sha256'][:12]}")
    if not args.no_index:
        _index(args)
        _models(args)


def _models(args: argparse.Namespace) -> None:
    from .retrieval.models import EMBEDDERS, RERANKER, local_path
    from .verify.nli import NLI_MODELS
    from .verify.service import ENCODER, NLI

    for spec in (EMBEDDERS[ENCODER], RERANKER, NLI_MODELS[NLI]):
        local_path(spec)
        print(f"Model ready: {spec.name}@{spec.revision[:8]}")


def _index(args: argparse.Namespace) -> None:
    from .corpus.build import load_corpus
    from .retrieval.hybrid import build_vectors
    from .verify.service import ENCODER

    sha = json.loads(c.CORPUS_SUMMARY_PATH.read_text())["sha256"]
    keys = [ENCODER, "minilm"] if getattr(args, "all", False) else [ENCODER]
    for key in keys:
        meta = c.INDEX_DIR / f"{key}.json"
        if meta.exists() and json.loads(meta.read_text())["corpus_sha256"] == sha:
            print(f"Vector index {key} is up to date.")
            continue
        print(f"Embedding the corpus with {key} (about a minute on a recent laptop) ...")
        build_vectors(load_corpus(), key, corpus_sha=sha)


def _verify(args: argparse.Namespace) -> None:
    from .verify.pipeline import ClaimError
    from .verify.service import load_verifier

    try:
        result = load_verifier().verify(args.claim)
    except ClaimError as exc:
        raise SystemExit(str(exc)) from None
    if args.json:
        print(json.dumps(result, indent=2, ensure_ascii=False))
        return
    confidence = "over 99%" if result["confidence"] > 0.99 else f"{result['confidence']:.0%}"
    print(f"\n{result['verdict']}  (confidence {confidence})\n{result['explanation']}\n")
    for number, item in enumerate(result["evidence"], 1):
        print(f"[{number}] {item['stance']:<8} {item['strength']:.2f}  {item['title']}\n    \"{item['quote']}\"\n    {item['url']}")


def _benchmark(args: argparse.Namespace) -> None:
    from .corpus.build import load_corpus
    from .evaluation import benchmark, reviews

    if args.action == "export-reviews":
        print(f"{reviews.export()} reviews written to {reviews.PATH}")
        return
    records = benchmark.compile_benchmark(load_corpus())
    if args.action == "compile":
        benchmark.save(records)
    elif records != benchmark.load():
        raise SystemExit("benchmark/claims.jsonl is out of date; run `python -m cyberverify benchmark compile`")
    print(json.dumps(benchmark.summary(records), indent=2))


def _evaluate(args: argparse.Namespace) -> None:
    from .evaluation import run
    from .retrieval.hybrid import load_retriever
    from .verify.nli import TransformerNLI
    from .verify.service import ENCODER, NLI

    report = run.evaluate(load_retriever(ENCODER), TransformerNLI(NLI))
    for split in run.EVAL_SPLITS:
        print(f"\n{split} ({report['verdicts'][split][run.MAIN]['claims']} claims)")
        for name, row in report["verdicts"][split].items():
            a, f = row["accuracy"], row["macro_f1"]
            line = f"  {name:<23} accuracy {a['value']:.3f} [{a['low']:.3f}, {a['high']:.3f}]"
            print(line + (f"   macro-F1 {f['value']:.3f} [{f['low']:.3f}, {f['high']:.3f}]" if f else ""))
    print(f"\nReport: {run.REPORT_PATH}")


def _select(args: argparse.Namespace) -> None:
    from .evaluation.select import select

    select()


def _serve(args: argparse.Namespace) -> None:
    from .api.app import serve

    serve()


def _keys(args: argparse.Namespace) -> None:
    from .api.settings import Settings
    from .api.store import Store

    settings = Settings()
    store = Store(settings.state_dir)
    if args.action == "create":
        key = store.create_key(args.name, args.rate or settings.key_rate)
        print(f"Created key {key['id']} ({key['name']}, {key['rate_per_minute']} requests per minute).\n{key['key']}\nIt is not stored and cannot be shown again.")
    elif args.action == "revoke":
        print("Revoked." if store.revoke_key(args.id) else "No active key with that id.")
    else:
        for row in store.list_keys():
            state = f"revoked {row['revoked_at']}" if row["revoked_at"] else "active"
            print(f"{row['id']:>4}  {row['prefix']}...  {row['name']:<24} {row['requests']:>7} requests  {state}")


def _owner_token(args: argparse.Namespace) -> None:
    from .api.settings import Settings
    from .api.store import Store

    print(Store(Settings().state_dir).ensure_owner_token(None, reset=True))


def main(argv: list[str] | None = None) -> None:
    parser = argparse.ArgumentParser(prog="cyberverify", description=__doc__)
    commands = parser.add_subparsers(dest="command", required=True)

    p = commands.add_parser("build", help="download the sources, build the corpus and vector index, download the models")
    p.add_argument("--no-index", action="store_true")
    p.set_defaults(run=_build)
    p = commands.add_parser("models", help="download the pinned models without building anything")
    p.set_defaults(run=_models)
    p = commands.add_parser("index", help="rebuild the vector index if the corpus changed")
    p.add_argument("--all", action="store_true", help="also build the index of the comparison model")
    p.set_defaults(run=_index)
    p = commands.add_parser("verify", help="check one claim")
    p.add_argument("claim")
    p.add_argument("--json", action="store_true")
    p.set_defaults(run=_verify)
    p = commands.add_parser("serve", help="start the web app and API")
    p.set_defaults(run=_serve)
    p = commands.add_parser("evaluate", help="run the benchmark and refit the calibration on dev")
    p.set_defaults(run=_evaluate)
    p = commands.add_parser("select", help="compare embedding and NLI models on dev")
    p.set_defaults(run=_select)
    p = commands.add_parser("benchmark", help="compile or check the benchmark, export human reviews")
    p.add_argument("action", choices=["compile", "check", "export-reviews"])
    p.set_defaults(run=_benchmark)
    p = commands.add_parser("keys", help="manage API keys")
    actions = p.add_subparsers(dest="action", required=True)
    create = actions.add_parser("create")
    create.add_argument("name")
    create.add_argument("--rate", type=int, help="requests per minute")
    actions.add_parser("list")
    revoke = actions.add_parser("revoke")
    revoke.add_argument("id", type=int)
    p.set_defaults(run=_keys)
    p = commands.add_parser("owner-token", help="replace the owner token and print the new one")
    p.set_defaults(run=_owner_token)

    args = parser.parse_args(argv)
    try:
        args.run(args)
    except (FileNotFoundError, RuntimeError, ValueError) as exc:
        sys.exit(f"error: {exc}")
