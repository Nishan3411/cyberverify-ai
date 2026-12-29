"use client";

import { useEffect, useState } from "react";
import { DataTable, Figure, IntervalPlot, LineChart, type Series } from "@/components/charts";
import { Loading, Notice, VerdictLabel } from "@/components/ui";
import { api, type Interval, messageOf, type Report, type Split, type VerdictMetrics } from "@/lib/api";
import { MODE_TEXT, percent, VERDICT_TEXT } from "@/lib/labels";

const MODES = ["bm25", "dense", "hybrid", "hybrid+rerank"];
const COLORS = ["var(--series-1)", "var(--series-2)", "var(--series-3)", "var(--series-4)"];
const CUTOFFS = [1, 3, 5, 10, 20];
const SPLIT_TEXT: Record<Split, string> = { test: "Held-out test", challenge: "Everyday wording", absolute: "Absolute claims" };
const SPLIT_NOTE: Record<Split, string> = {
  test: "Whole topics were kept out of the split used for tuning.",
  challenge: "Claims phrased the way people say them, written before looking at the documents.",
  absolute: "Claims such as “X always prevents Y”, half of them true.",
};
const interval = (i: Interval) => `${percent(i.value, 1)} (${percent(i.low, 1)} to ${percent(i.high, 1)})`;

function Tile({ label, value, detail }: { label: string; value: string; detail: string }) {
  return <div className="tile"><p>{label}</p><strong>{value}</strong><span>{detail}</span></div>;
}

function Confusion({ metrics, report }: { metrics: VerdictMetrics; report: Report }) {
  return (
    <figure className="figure">
      <figcaption>
        <h3>Where verdicts go wrong</h3>
        <p>Rows are the benchmark label, columns are the system’s verdict. The diagonal is correct.</p>
      </figcaption>
      <div className="table-scroll" tabIndex={0} role="region" aria-label="Confusion matrix">
        <table className="confusion">
          <thead><tr><th scope="col">Label</th>{report.labels.map((l) => <th key={l} scope="col">{VERDICT_TEXT[l]}</th>)}<th scope="col">F1</th></tr></thead>
          <tbody>
            {report.labels.map((label, r) => {
              const row = metrics.confusion[r] ?? [];
              const total = row.reduce((a, b) => a + b, 0) || 1;
              return (
                <tr key={label}>
                  <th scope="row">{VERDICT_TEXT[label]}</th>
                  {row.map((count, column) => (
                    <td key={column} className={column === r ? "hit" : undefined} style={{ "--share": `${Math.round((count / total) * 70)}%` } as React.CSSProperties}>{count}</td>
                  ))}
                  <td className="plain">{metrics.per_class[label].f1.toFixed(2)}</td>
                </tr>
              );
            })}
          </tbody>
        </table>
      </div>
    </figure>
  );
}

function Dashboard({ report }: { report: Report }) {
  const [split, setSplit] = useState<Split>("test");
  const verdicts = report.verdicts[split];
  const main = verdicts[report.main_system];
  const calibration = report.calibration[split];
  if (!main) return <Notice tone="error">The evaluation file does not contain the main system.</Notice>;
  const systems = ["majority", "claim_only", ...MODES].filter((name) => verdicts[name]);
  const retrieval: Series[] = MODES.map((mode, index) => ({
    name: MODE_TEXT[mode] ?? mode, color: COLORS[index] ?? "", points: CUTOFFS.map((k) => ({ x: k, y: report.retrieval[split][mode]?.[`recall@${k}`]?.value ?? 0 })),
  }));
  const reliability: Series[] = ([["Before scaling", "before", COLORS[1]], ["After scaling", "after", COLORS[0]]] as const).map(([name, key, color]) => ({
    name, color: color ?? "", points: calibration[key].bins.map((b) => ({ x: b.confidence, y: b.accuracy, weight: b.count, note: `of ${b.count} claims` })),
  }));
  const errors = report.errors.filter((e) => e.split === split);
  const review = report.human_review;

  return (
    <>
      <div className="split-picker" role="group" aria-label="Benchmark split">
        {(["test", "challenge", "absolute"] as const).map((name) => (
          <button key={name} type="button" aria-pressed={split === name} onClick={() => setSplit(name)}>
            {SPLIT_TEXT[name]} <span>{report.benchmark[name].total}</span>
          </button>
        ))}
      </div>
      <p className="split-note">{SPLIT_NOTE[split]}</p>

      <div className="tiles">
        <Tile label="Accuracy" value={percent(main.accuracy.value, 1)} detail={`95% interval ${percent(main.accuracy.low)} to ${percent(main.accuracy.high)}`} />
        {main.macro_f1 && <Tile label="Macro F1" value={main.macro_f1.value.toFixed(3)} detail={`95% interval ${main.macro_f1.low.toFixed(2)} to ${main.macro_f1.high.toFixed(2)}`} />}
        <Tile label="Cited passage in top 5" value={percent(report.retrieval[split][report.main_system]?.["recall@5"]?.value ?? 0, 1)} detail="mean recall over claims with evidence" />
        <Tile label="Calibration error" value={calibration.after.ece.value.toFixed(3)} detail={`${calibration.before.ece.value.toFixed(3)} before temperature scaling`} />
      </div>

      <div className="figures">
        <Figure
          title="Does each retrieval stage help?" note="Verdict accuracy with 95% bootstrap intervals. Each system was tuned on the development split only."
          head={["System", "Accuracy", "Macro F1", "p-value against main"]}
          rows={systems.map((name) => {
            const row = verdicts[name] as VerdictMetrics;
            return [MODE_TEXT[name] ?? name, interval(row.accuracy), row.macro_f1 ? row.macro_f1.value.toFixed(3) : "", report.significance[split][name]?.p_value.toFixed(3) ?? ""];
          })}
        >
          <IntervalPlot label="Accuracy" rows={systems.map((name) => ({ name: MODE_TEXT[name] ?? name, ...(verdicts[name] as VerdictMetrics).accuracy, strong: name === report.main_system }))} />
        </Figure>
        <Figure
          title="Is the cited passage found?" note="Share of cited passages among the first k results. Other passages can hold equally good evidence, so this is a lower bound."
          legend={retrieval} head={["System", ...CUTOFFS.map((k) => `Recall@${k}`), "MRR@10"]}
          rows={MODES.map((m) => [MODE_TEXT[m] ?? m, ...CUTOFFS.map((k) => percent(report.retrieval[split][m]?.[`recall@${k}`]?.value ?? 0, 1)), (report.retrieval[split][m]?.["mrr@10"]?.value ?? 0).toFixed(3)])}
        >
          <LineChart series={retrieval} xTicks={CUTOFFS} spaced xLabel="Results read" yLabel="Recall" label="Recall at 1, 3, 5, 10 and 20 for four retrieval systems" xFormat={String} />
        </Figure>
        <Figure
          title="Can the confidence be trusted?" note="On the dashed line, claims given 80% confidence are right 80% of the time. Bigger dots hold more claims."
          legend={reliability} head={["Scaling", "Mean confidence", "Accuracy", "Claims"]}
          rows={(["before", "after"] as const).flatMap((key) => calibration[key].bins.map((b) => [key === "before" ? "Before" : "After", percent(b.confidence, 1), percent(b.accuracy, 1), b.count]))}
        >
          <LineChart series={reliability} xTicks={[0.3, 0.4, 0.5, 0.6, 0.7, 0.8, 0.9, 1]} xLabel="Confidence" yLabel="Accuracy" diagonal label="Reliability diagram before and after temperature scaling" xFormat={(x) => percent(x)} />
        </Figure>
        <Confusion metrics={main} report={report} />
      </div>

      <section className="block">
        <h2>Every mistake on this split</h2>
        {errors.length ? (
          <DataTable
            head={["Claim", "Benchmark label", "Verdict", "Confidence", "What went wrong"]}
            rows={errors.map((e) => [<span key="c">{e.claim} <small>{e.id}</small></span>, <VerdictLabel key="g" verdict={e.gold} />, <VerdictLabel key="p" verdict={e.predicted} />, percent(e.confidence), e.type])}
          />
        ) : <p>No mistakes on this split.</p>}
      </section>

      <section className="block">
        <h2>Checks on the benchmark itself</h2>
        <ul className="plain-list">
          <li>
            <strong>Do the claims give themselves away?</strong> A classifier that sees only the claim text, never any evidence, reaches{" "}
            {percent(verdicts.claim_only?.accuracy.value ?? 0, 1)}. Guessing the most common development label gives {percent(verdicts.majority?.accuracy.value ?? 0, 1)}.
          </li>
          <li>
            <strong>What if retrieval were perfect?</strong> Reading only the passage the benchmark cites gives{" "}
            {percent(verdicts.cited_passage?.accuracy.value ?? 0, 1)} on the {verdicts.cited_passage?.claims} claims that have one.
          </li>
          <li>
            <strong>Do people agree with the labels?</strong>{" "}
            {review.reviewed
              ? `${review.reviewed} of ${review.total} claims have been reviewed. Agreement is ${percent(review.agreement ?? 0)}, Cohen’s kappa ${review.kappa?.toFixed(2)}.`
              : `No one has reviewed them yet: 0 of ${review.total}.`}
          </li>
        </ul>
      </section>

      {report.model_selection && (
        <section className="block">
          <h2>How the models were chosen</h2>
          <p>Compared on the {report.model_selection.claims} development claims only.</p>
          <DataTable head={["NLI model", "Evidence shown", "Macro F1", "Accuracy", "Seconds"]} rows={report.model_selection.nli.map((r) => [r.nli, r.premise, r.macro_f1.toFixed(3), percent(r.accuracy, 1), r.seconds])} />
        </section>
      )}

      <section className="block">
        <h2>Recorded runs</h2>
        <DataTable
          head={["Run", "Commit", "Metrics"]}
          rows={report.runs.map((run) => [run.id, `${run.environment.commit}${run.environment.uncommitted_changes ? " + changes" : ""}`, Object.entries(run.metrics).map(([k, v]) => `${k.replaceAll("_", " ")} ${v}`).join(", ")])}
        />
        <p className="fine">Median time for one claim: {report.latency_ms.p50} ms, 95th percentile {report.latency_ms.p95} ms, measured over {report.latency_ms.claims} claims on the machine that ran the evaluation.</p>
      </section>
    </>
  );
}

export default function EvaluationPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Report>("/evaluation").then(setReport, (problem) => setError(messageOf(problem)));
  }, []);
  return (
    <>
      <div className="page-head">
        <h1>How often is it right?</h1>
        <p>Results on a benchmark of cybersecurity claims, each tied to a passage in the knowledge base or marked as unanswerable from it.</p>
      </div>
      <Notice title="Preliminary results">
        <p>The claims and their labels were written by an AI model and have not been independently verified by people. Read these numbers as a guide for development, not as proof of accuracy.</p>
      </Notice>
      {error ? <Notice tone="error" title="No results to show"><p>{error}</p></Notice> : report ? <Dashboard report={report} /> : <Loading label="Loading results" />}
    </>
  );
}
