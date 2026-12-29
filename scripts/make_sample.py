"""Write `data/sample/`: a few documents from the full corpus, used by the end-to-end test and CI."""

import sys
from pathlib import Path

sys.path.insert(0, str(Path(__file__).resolve().parent.parent))

from cyberverify import config as c  # noqa: E402
from cyberverify.corpus.build import load_corpus, write_corpus  # noqa: E402

DOCUMENTS = {"gsa-https:faq", "gsa-https:index", "owasp:Password_Storage_Cheat_Sheet", "cwe:89", "cwe:79", "nist-800-63b:authenticators", "nist-800-53:ia-5"}

if __name__ == "__main__":
    target = c.ROOT / "data" / "sample"
    passages = [p for p in load_corpus() if p["doc_id"] in DOCUMENTS]
    summary = write_corpus(passages, target / "corpus.jsonl", target / "corpus_summary.json")
    print(f"{summary['passages']} passages from {summary['documents']} documents")
