"use client";

import Link from "next/link";
import { useState } from "react";
import { VerdictLabel } from "@/components/marks";
import { Confirm, Empty, Head, Menu, Pages, Pick, SortHead, useDesk } from "@/components/ui";
import { csv, isClose, sure, VERDICT_TEXT, VERDICTS } from "@/lib/labels";
import { save, useStored, when } from "@/lib/store";

export default function HistoryPage() {
  const desk = useDesk(), [items, setItems] = useStored("history"), [find, setFind] = useState(""), [verdict, setVerdict] = useState(""), [sort, setSort] = useState<{ k: "at" | "claim" | "verdict" | "confidence"; up: boolean }>({ k: "at", up: false }), [page, setPage] = useState(0), [asking, setAsking] = useState(false), per = 25;
  const value = (p: (typeof items)[number]) => (sort.k === "at" ? p.at : p.result[sort.k]), list = items.filter((p) => (!verdict || p.result.verdict === verdict) && p.result.claim.toLowerCase().includes(find.toLowerCase())).sort((a, b) => (value(a) < value(b) ? -1 : 1) * (sort.up ? 1 : -1));
  const drop = (next: typeof items, text: string) => { const old = items; setItems(next); desk.say(text, { name: "Undo", run: () => setItems(old) }); };
  return (
    <>
      <Head title="History" actions={items.length > 0 && <><button type="button" onClick={() => save("checked-claims.csv", csv([["Checked at", "Claim", "Verdict", "Confidence", "Conflicting", "First quote", "Source"], ...list.map((p) => [p.at, p.result.claim, VERDICT_TEXT[p.result.verdict], p.result.confidence, p.result.conflicting_evidence ? "yes" : "no", p.result.evidence[0]?.quote, p.result.evidence[0]?.url])]), "text/csv")}>Export CSV</button><button type="button" onClick={() => setAsking(true)}>Clear</button></>}>The last 200 checks from this browser. The server does not keep claims.</Head>
      {!items.length ? <Empty title="Nothing checked yet"><p>Results appear here as soon as you <Link href="/">check a claim</Link>.</p></Empty> : <>
        <div className="filters"><label className="field">Search<input type="search" value={find} onChange={(e) => { setFind(e.target.value); setPage(0); }} /></label><Pick label="Verdict" value={verdict} options={[["", "All verdicts"], ...VERDICTS.map((v) => [v, VERDICT_TEXT[v]] as [string, string])]} onChange={(v) => { setVerdict(v); setPage(0); }} /></div>
        <div className="table-scroll"><table className="wide"><thead><tr><SortHead k="claim" name="Claim" sort={sort} onSort={setSort} /><SortHead k="verdict" name="Verdict" sort={sort} onSort={setSort} /><SortHead className="x" k="confidence" name="Confidence" sort={sort} onSort={setSort} /><SortHead className="x" k="at" name="Checked" sort={sort} onSort={setSort} /><th><span className="sr-only">Actions</span></th></tr></thead><tbody>{list.slice(page * per, (page + 1) * per).map((p) => <tr key={p.id}><th scope="row"><Link className="row-link words" href={`/?past=${p.id}`}>{p.result.claim}</Link></th><td><VerdictLabel verdict={p.result.verdict} close={isClose(p.result)} />{p.result.conflicting_evidence && !isClose(p.result) && <small>some passages disagree</small>}</td><td className="n x">{sure(p.result.confidence)}</td><td className="x">{when(p.at)}</td><td><Menu label={`Actions for: ${p.result.claim}`} items={[["Save to a project", () => desk.keep({ claim: p })], ["Check again", () => { location.href = `/?claim=${encodeURIComponent(p.result.claim)}&run=1`; }], ["Remove", () => drop(items.filter((x) => x.id !== p.id), "Removed from the history.")]]} /></td></tr>)}</tbody></table></div>
        {!list.length && <p className="note">Nothing matches these filters.</p>}<Pages page={page} pages={Math.ceil(list.length / per)} onPage={setPage} /></>}
      {asking && <Confirm title="Clear the history?" yes="Clear" onYes={() => drop([], "History cleared.")} onClose={() => setAsking(false)}>This removes {items.length} results from this browser. Projects keep their claims.</Confirm>}
    </>
  );
}
