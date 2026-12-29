# Third-party material

The code in this repository is under the MIT licence (see `LICENSE`). The material below is not.

## Knowledge base

`python -m cyberverify build` downloads these documents to your computer. The repository itself contains only a sample
of them in `data/sample/` and the short quotations in `benchmark/`, all under the licence of their source.

| Source | Publisher | Licence | Changes made |
|---|---|---|---|
| [OWASP Cheat Sheet Series](https://cheatsheetseries.owasp.org/) | OWASP Foundation | [CC BY-SA 4.0](https://creativecommons.org/licenses/by-sa/4.0/) | Split into passages, Markdown and code blocks removed |
| [Common Weakness Enumeration](https://cwe.mitre.org/) | The MITRE Corporation | [CWE Terms of Use](https://cwe.mitre.org/about/termsofuse.html). Copyright 2006-2026, The MITRE Corporation. CWE is a trademark of MITRE. | Selected fields, split into passages |
| [NIST SP 800-53 Rev. 5](https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final) | NIST | US Government work, not subject to copyright in the United States | Split into passages, parameters filled with placeholders |
| [NIST SP 800-218](https://csrc.nist.gov/pubs/sp/800/218/final) | NIST | US Government work, not subject to copyright in the United States | Split into passages |
| [NIST SP 800-63B-4](https://pages.nist.gov/800-63-4/sp800-63b.html) | NIST | US Government work, not subject to copyright in the United States | Split into passages |
| [The HTTPS-Only Standard](https://github.com/GSA/https) | US CIO Council, GSA | CC0 1.0 | Split into passages, Markdown removed |

Text taken from the OWASP Cheat Sheet Series stays under CC BY-SA 4.0, also inside `data/sample/`, the benchmark and
any corpus or container image you build. If you share one of those, keep this notice with it. None of these
publishers endorses this project.

## Models

Downloaded from Hugging Face at pinned revisions, never redistributed here.

| Model | Used for | Licence |
|---|---|---|
| `BAAI/bge-small-en-v1.5` | Embeddings | MIT |
| `cross-encoder/ms-marco-MiniLM-L6-v2` | Reranking | Apache-2.0 |
| `MoritzLaurer/DeBERTa-v3-large-mnli-fever-anli-ling-wanli` | Natural language inference | MIT |

`all-MiniLM-L6-v2`, `nli-deberta-v3-base`, `nli-deberta-v3-small` (Apache-2.0) and
`DeBERTa-v3-base-mnli-fever-anli` (MIT) are only used by the model comparison.

## Fonts and libraries in the site

Atkinson Hyperlegible and Crimson Pro are under the SIL Open Font License 1.1. Swagger UI is under Apache-2.0.
