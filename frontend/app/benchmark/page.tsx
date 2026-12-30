"use client";

import Link from "next/link";
import { Fragment, useEffect, useState } from "react";
import { VerdictLabel } from "@/components/marks";
import { Head, Loading, Notice, Pages, Pick, SortHead, useDesk, useQuery } from "@/components/ui";
import { type BenchmarkClaim, docOf, messageOf, once } from "@/lib/api";
import { csv, percent, plural, VERDICT_TEXT, VERDICTS } from "@/lib/labels";
import { save } from "@/lib/store";

const SPLITS: Record<string, string> = { dev: "Development", test: "Held-out test", challenge: "Everyday wording", absolute: "Absolute claims" };
export default function BenchmarkPage() {
  const desk = useDesk(), [all, setAll] = useState<BenchmarkClaim[] | null>(null), [error, setError] = useState(""), [find, setFind] = useQuery("find"), [split, setSplit] = useQuery("split"), [label, setLabel] = useQuery("label"), [outcome, setOutcome] = useQuery("outcome"), [open, setOpen] = useState(""), [sort, setSort] = useState<{ k: "id" | "claim" | "split" | "label"; up: boolean }>({ k: "id", up: true }), [page, setPage] = useState(0), per = 25;
  useEffect(() => { once<{ claims: BenchmarkClaim[] }>("/benchmark").then((d) => setAll(d.claims), (e) => setError(messageOf(e))); }, []);
  const right = (c: BenchmarkClaim) => (c.prediction ? c.prediction.predicted === c.label : null), list = (all ?? []).filter((c) => (!split || c.split === split) && (!label || c.label === label) && (!outcome || (outcome === "wrong" ? right(c) === false : right(c) === true)) && `${c.id} ${c.claim} ${c.group} ${c.kind}`.toLowerCase().includes(find.toLowerCase())).sort((a, b) => a[sort.k].localeCompare(b[sort.k]) * (sort.up ? 1 : -1)), set = (f: (v: string) => void) => (v: string) => { f(v); setPage(0); };
  return (
    <>
      <Head title="The benchmark" actions={all && <button type="button" onClick={() => save("benchmark.csv", csv([["Id", "Claim", "Label (AI-written)", "Split", "Kind", "Verdict", "Confidence", "Reason"], ...list.map((c) => [c.id, c.claim, VERDICT_TEXT[c.label], c.split, c.kind, c.prediction ? VERDICT_TEXT[c.prediction.predicted] : "", c.prediction?.confidence, c.rationale])]), "text/csv")}>Export CSV</button>}>273 claims with a label, a reason and, where one exists, the passage that decides them.</Head>
      <Notice title="An AI model wrote these claims and labels"><p>No person has verified them. If you want to help with that, start with the <Link href="/review/">label review</Link> before you read on, because this page gives the labels away.</p></Notice>
      {error && <Notice tone="error"><p>{error}</p></Notice>}
      {!all ? !error && <Loading label="Loading the claims" /> : <>
        <div className="filters"><label className="field">Search<input type="search" value={find} onChange={(e) => set(setFind)(e.target.value)} /></label><Pick label="Part" value={split} options={[["", "All parts"], ...Object.entries(SPLITS)]} onChange={set(setSplit)} /><Pick label="Label" value={label} options={[["", "All labels"], ...VERDICTS.map((v) => [v, VERDICT_TEXT[v]] as [string, string])]} onChange={set(setLabel)} /><Pick label="Result" value={outcome} options={[["", "All results"], ["wrong", "Verdict differs from label"], ["right", "Verdict equals label"]]} onChange={set(setOutcome)} /><p className="note" role="status">{plural(list.length, "claim")}</p></div>
        <div className="table-scroll"><table className="wide claims-table"><thead><tr><SortHead k="claim" name="Claim" sort={sort} onSort={setSort} /><SortHead k="label" name="Label" sort={sort} onSort={setSort} /><th scope="col">Verdict</th><SortHead className="x" k="split" name="Part" sort={sort} onSort={setSort} /></tr></thead><tbody>{list.slice(page * per, (page + 1) * per).map((c) => <Fragment key={c.id}><tr data-open={open === c.id ? "" : undefined}><th scope="row"><button type="button" className="row-link words" aria-expanded={open === c.id} onClick={() => setOpen(open === c.id ? "" : c.id)}>{c.claim}</button></th><td><VerdictLabel verdict={c.label} /></td><td>{c.prediction ? <><VerdictLabel verdict={c.prediction.predicted} />{right(c) === false && <small className="bad">differs, {percent(c.prediction.confidence)}</small>}</> : <small>used for tuning</small>}</td><td className="x">{SPLITS[c.split]}</td></tr>
          {open === c.id && <tr className="detail"><td colSpan={4}><p><b>Reason for the label:</b> {c.rationale}</p>{c.evidence.map((e) => <blockquote key={e.passage_id} className="words">{e.quote}<footer><button type="button" className="row-link" onClick={() => desk.read(e.passage_id, e.quote)}>{docOf(e.passage_id)}</button></footer></blockquote>)}<p className="actions"><Link className="button" href={`/?claim=${encodeURIComponent(c.claim)}&run=1`}>Check it now</Link><small>{c.id}, {c.kind}, topic {c.group}</small></p></td></tr>}</Fragment>)}</tbody></table></div>
        {!list.length && <p className="note">No claim matches these filters.</p>}<Pages page={page} pages={Math.ceil(list.length / per)} onPage={setPage} /></>}
    </>
  );
}
