# Evaluation

**The claims and labels in this benchmark were written by an AI model and have not been independently verified by people.
All results here are preliminary.** They show how the parts of the system compare. They do not show how accurate it is
on real-world claims.

## The benchmark

`benchmark/claims.jsonl` holds 273 claims. A claim that can be decided cites a verbatim quote from the knowledge base. A
claim labelled NOT_ENOUGH_INFO has a reason why the documents do not settle it. Every record says
`"label_origin": "ai:claude"` and `"human_verified": false`.

| Split | Claims | Supports | Refutes | Not enough info | Purpose |
|---|---:|---:|---:|---:|---|
| `dev` | 85 | 30 | 27 | 28 | Choosing models and fitting the two decision parameters |
| `test` | 119 | 38 | 41 | 40 | Main result |
| `challenge` | 45 | 11 | 24 | 10 | Everyday wording, written before looking at the documents |
| `absolute` | 24 | 12 | 12 | 0 | Claims with "always", "guarantees" and similar words |

Related claims form a topic group, and a whole group goes to `dev` or `test`, so near-duplicates never sit on both sides.

### Known weaknesses

- **One author, and an AI.** The model that wrote the claims also wrote the labels. Its mistakes and its style are in
  both. There is no second annotator, so there is no agreement score yet.
- **Claims were often written from a passage.** That makes the passage easier to find than for a claim written by a
  stranger. The `challenge` split was added to measure this effect, and its scores are clearly lower.
- **Some labels were checked with the system's own search.** Before any evaluation, passages retrieved for the
  NOT_ENOUGH_INFO claims were read to see whether the documents answer them after all. A few claims were relabelled or
  removed. Evidence the search misses may remain unnoticed.
- **It is small.** Intervals are wide, and most differences between neighbouring systems are not significant.
- The earlier FinalYear repository has candidate claims that are marked as unverified. None of them is used here.

## Results

Run `20261229-212753-evaluate` on an Apple M5 with 16 GB, using the GPU. Command: `python -m cyberverify evaluate`.

Verdict accuracy with 95% intervals:

| System | `test` (119) | `challenge` (45) | `absolute` (24) |
|---|---|---|---|
| Majority label | 31.9% (23.5 to 40.3) | 24.4% (13.3 to 37.8) | 50.0% (29.2 to 70.8) |
| Claim text only, no evidence | 59.7% (51.3 to 68.1) | 44.4% (31.1 to 60.0) | 50.0% (29.2 to 70.8) |
| BM25 only | 91.6% (86.6 to 96.6) | 71.1% (57.8 to 84.4) | 100% |
| Dense only | 92.4% (87.4 to 96.6) | 82.2% (71.1 to 93.3) | 87.5% (75.0 to 100) |
| Hybrid | 91.6% (86.6 to 96.6) | 71.1% (57.8 to 84.4) | 95.8% (87.5 to 100) |
| **Hybrid + reranker** | **93.3%** (88.2 to 97.5) | **80.0%** (68.9 to 91.1) | **100%** |
| Given the cited passage | 100% of 79 | 77.1% of 35 (62.9 to 88.6) | 100% |

Macro F1 of the full system is 0.933 (0.884 to 0.974) on `test` and 0.782 (0.639 to 0.900) on `challenge`. An interval
of zero width at 100% only means that no mistake was sampled, not that none is possible.

Retrieval, for claims that cite evidence. Recall counts only the cited passages, so it is a lower bound:

| System | `test` R@1 | R@5 | R@10 | R@20 | MRR@10 | `challenge` R@5 | MRR@10 |
|---|---:|---:|---:|---:|---:|---:|---:|
| BM25 only | 39.2 | 68.9 | 75.4 | 82.3 | 0.523 | 62.9 | 0.356 |
| Dense only | 42.0 | 67.6 | 79.2 | 89.9 | 0.551 | 68.6 | 0.464 |
| Hybrid | 48.4 | 70.1 | 78.0 | 88.6 | 0.582 | 80.0 | 0.487 |
| **Hybrid + reranker** | **57.0** | **79.2** | **91.1** | **93.7** | **0.669** | **91.4** | **0.614** |

Calibration, before and after temperature scaling (T = 0.42, fitted on `dev`). Lower is better:

| Split | ECE before | ECE after | Brier before | Brier after | Log loss before | Log loss after |
|---|---:|---:|---:|---:|---:|---:|
| `test` | 0.059 | 0.061 | 0.115 | 0.128 | 0.191 | 0.233 |
| `challenge` | 0.158 | 0.169 | 0.295 | 0.366 | 0.535 | 1.025 |

One claim takes 0.9 s at the median and 1.2 s at the 95th percentile, over 30 claims checked one at a time.

### What the numbers say

- **The reranker finds better passages, but the verdict gain is not proven.** It adds nine points of recall at 5 on
  `test`. Verdict accuracy rises by less than two points against each other mode, and no difference is significant
  (p between 0.38 and 0.76). On `challenge`, dense retrieval alone did slightly better, by one claim.
- **Temperature scaling did not help.** It was fitted on `dev`, which turned out to be too easy: the system scores 97.7%
  there. The fitted temperature makes verdicts more confident, and that is wrong on held-out claims, above all on
  `challenge`, where log loss nearly doubles. Treat a high confidence as a ranking, not as a probability. The setting
  was kept because changing it after seeing these results would be tuning on the test data.
- **Everyday wording is much harder.** Accuracy drops from 93.3% to 80.0%. Even with the cited passage in hand the model
  reaches only 77.1% there, so reading is the bottleneck, not search.
- **The claims leak a little.** Claim text alone reaches 59.7% on `test`, well above guessing. Part of every score comes
  from wording patterns.

### Errors

The site lists every mistake. There are 17 on `test` and `challenge` together:

| Cause | `test` | `challenge` |
|---|---:|---:|
| Cited passage not among the five that were read | 4 | 2 |
| Evidence was read but misunderstood | 2 | 2 |
| Abstained although the evidence was there | 0 | 4 |
| Gave a verdict where it should have abstained | 2 | 1 |

"HTTPS guarantees that a website is trustworthy" is one of them. The benchmark says REFUTES. The system finds the
passage that says HTTPS guarantees only the connection, "not the systems themselves", but also one that promises
"authenticity", and leans towards SUPPORTS with 59%. The site shows this as "The sources conflict" with both passages.

The highlighted sentence was the cited one, or part of it, for 79% of the 48 development claims where this could be
checked. That was a one-off measurement during development and is not part of the `evaluate` command.

## Protocol

- The abstain constant and the temperature are fitted on `dev` by grid search on log loss, separately for each retrieval
  mode, so no system in the ablation is held back by settings made for another.
- Models were compared on `dev` only: two embedding models, and four NLI models with three premise formats each. The
  results are in `artifacts/model_selection.json`. The highest macro F1 decided.
- Intervals are 95% percentile bootstrap intervals over claims, 2,000 samples. P-values come from a paired bootstrap.
- Retrieval always searches all 9,689 passages and never sees the citations.

### How often the held-out splits were scored

No parameter was fitted on `test`, `challenge` or `absolute`. They were scored in several rounds during development,
so they are not perfectly untouched:

1. **First complete system** (base NLI model on three-sentence windows). Test accuracy 90.8%, challenge 82.2%. This is
   the only score taken before anyone had seen a held-out result.
2. **A rule for absolute claims**, added after round 1 showed the HTTPS claim going wrong. The `absolute` split was
   written to test it and rejected it: 75.0% with the rule, 95.8% without. On test it had looked like a gain, from
   90.8% to 91.6%.
3. **Large NLI model on whole passages**, chosen on `dev`, where macro F1 rose from 0.930 to 0.977. The reason to try it
   was that everyday claims outside the benchmark produced false conflicts.
4. **The final run**, the same system from a clean commit. These are the numbers above.

`artifacts/runs/` has one file for each round.

## Checking the labels yourself

The most valuable improvement to this project is a person reading the labels.

1. Start the server and open **Label review**. Sign in with the owner token.
2. Judge each claim using only the passages shown. There are always six, cited or not, so their number gives nothing
   away. The AI label appears after you answer.
3. The page shows your agreement with the AI labels and Cohen's kappa. The evaluation page also shows how the system
   scores against your labels on held-out claims.
4. Run `python -m cyberverify benchmark export-reviews` to write `benchmark/human_reviews.jsonl`.

With two or more reviewers, let each use their own name. To correct a label, edit the text file in `benchmark/source/`,
then run `python -m cyberverify benchmark compile` and `python -m cyberverify evaluate`. A review only counts for the
exact wording that was judged.

## Reproducing

```bash
python -m cyberverify build
python -m cyberverify benchmark check
python -m cyberverify evaluate
python -m cyberverify index --all && python -m cyberverify select
```

The last line repeats the model comparison and downloads the four extra models.
