"use client";

import { useState } from "react";
import type { Inspection } from "@/lib/api";
import { MODE_TEXT, MODES, percent, plural, short, SOURCE_TEXT, sure } from "@/lib/labels";
import { Mark, VerdictLabel } from "./marks";
import { Tabs } from "./ui";

/** How strong each side is, against the strength that a verdict needs. A log scale, as the decision uses logarithms. */
export function Scale({ support, refute, abstain }: { support: number; refute: number; abstain: number }) {
  const x = (v: number) => `${((Math.log10(Math.max(v, 0.0001)) + 4) / 4) * 100}%`;
  return (
    <figure className="scale" role="img" aria-label={`Strongest support ${support.toFixed(3)}, strongest contradiction ${refute.toFixed(3)}, needed for a verdict ${abstain}`}>
      <div><span>Strongest support</span><i><b className="fill-SUPPORTS" style={{ width: x(support) }} /></i><span>{support.toFixed(3)}</span></div>
      <div><span>Strongest contradiction</span><i><b className="fill-REFUTES" style={{ width: x(refute) }} /></i><span>{refute.toFixed(3)}</span></div>
      <div className="limit"><span>Needed for a verdict</span><i><u style={{ left: x(abstain) }} /></i><span>{abstain.toFixed(2)}</span></div>
      <div className="ticks" aria-hidden="true"><span /><i>{[0.0001, 0.001, 0.01, 0.1, 1].map((v) => <em key={v} style={{ left: x(v) }}>{v}</em>)}</i><span /></div>
    </figure>
  );
}

const W = 1000, ROW = 9;
/** Two ranked lists on the outside, the merged and reranked list in the middle. A line is one passage. */
export function Convergence({ r, onOpen }: { r: Inspection; onOpen?: (id: string) => void }) {
  const [over, setOver] = useState<string | null>(null), H = 50 * ROW + 40, read = new Set(r.modes[r.main_mode].passages), y = (rank: number) => 30 + (rank - 0.5) * ROW, mid = (rank: number) => 30 + (rank - 0.5) * 15;
  const named = r.candidates.find((c) => c.passage_id === over);
  return (
    <figure className="converge">
      <svg viewBox={`0 0 ${W} ${H}`} role="img" aria-label={`Keyword search found ${r.counts.bm25} passages, search by meaning ${r.counts.dense}, both the same ${r.counts.both}. ${r.counts.reranked} were reranked and ${r.counts.read} were read.`} onPointerLeave={() => setOver(null)}>
        <text x="10" y="16">Keywords, {r.counts.bm25}</text><text x={W / 2} y="16" textAnchor="middle">Reranked, {r.counts.reranked}</text><text x={W - 10} y="16" textAnchor="end">Meaning, {r.counts.dense}</text>
        {r.candidates.map((c) => {
          const m = c.rerank_rank, cls = `${read.has(c.passage_id) ? "read" : ""} ${over === c.passage_id ? "over" : ""}`, bend = (x0: number, y0: number, x1: number, y1: number) => `M${x0} ${y0}C${(x0 + x1) / 2} ${y0} ${(x0 + x1) / 2} ${y1} ${x1} ${y1}`;
          return <g key={c.passage_id} className={cls} onPointerEnter={() => setOver(c.passage_id)} onClick={() => onOpen?.(c.passage_id)}>
            {c.bm25 && <path className="tick" d={`M10 ${y(c.bm25.rank)}h110`} />}{c.dense && <path className="tick" d={`M${W - 10} ${y(c.dense.rank)}h-110`} />}
            {m && c.bm25 && <path className="join" d={bend(120, y(c.bm25.rank), W / 2 - 70, mid(m))} />}{m && c.dense && <path className="join" d={bend(W - 120, y(c.dense.rank), W / 2 + 70, mid(m))} />}
            {m && <path className="mid" d={`M${W / 2 - 70} ${mid(m)}h140`} />}
          </g>;
        })}
      </svg>
      <figcaption>{named ? <><b>{short(named.title)}</b>, {named.section}. Keywords {named.bm25?.rank ?? "not found"}, meaning {named.dense?.rank ?? "not found"}, reranked {named.rerank_rank ?? "not chosen"}.</> : <>{r.counts.both} passages were found by both. The {r.counts.read} dark ones were read.</>}</figcaption>
    </figure>
  );
}

export function Details({ r, onOpen }: { r: Inspection; onOpen: (id: string) => void }) {
  const [tab, setTab] = useState<"way" | "modes" | "all">("way"), main = r.modes[r.main_mode], [more, setMore] = useState(false), rows = more ? r.candidates : r.candidates.filter((c) => c.rerank_rank).sort((a, b) => a.rerank_rank! - b.rerank_rank!).slice(0, 12), name = new Map(r.candidates.map((c) => [c.passage_id, c]));
  return (
    <Tabs label="How this was found" value={tab} onChange={setTab} tabs={[["way", "The search"], ["modes", "Four methods compared"], ["all", "All candidates"]]}>
      {tab === "way" && <div className="way"><div>
        <h3>Words searched for</h3><ul className="terms">{r.words.map((w) => <li key={w.word}><b className="words">{w.word}</b><span>{plural(w.passages, "passage")}</span></li>)}</ul><p className="note">Rare words count more in the keyword search. The search by meaning uses the whole sentence.</p>
        <h3>The decision</h3><Scale support={main.support} refute={main.refute} abstain={main.abstain} /></div><Convergence r={r} onOpen={onOpen} /></div>}
      {tab === "modes" && <><p className="note">The same claim with each search method. Every method has its own threshold, fitted on development claims.</p><div className="methods">{MODES.map((m) => { const x = r.modes[m]; return <section key={m} data-main={m === r.main_mode ? "" : undefined}><h3>{MODE_TEXT[m]}{m === r.main_mode && <small>in use</small>}</h3><p><VerdictLabel verdict={x.verdict} /> <b>{sure(x.confidence)}</b></p><ol>{x.passages.map((id) => { const c = name.get(id)!, stance = !c.read ? "RELATED" : c.read.entails > Math.max(0.5, c.read.contradicts) ? "SUPPORTS" : c.read.contradicts > 0.5 ? "REFUTES" : "RELATED"; return <li key={id}><Mark of={stance} size={13} /><button type="button" className="row-link" onClick={() => onOpen(id)}>{short(c.title)}</button><small>{c.section}</small></li>; })}</ol></section>; })}</div></>}
      {tab === "all" && <><div className="table-scroll" tabIndex={0} role="region" aria-label="Candidate passages"><table><thead><tr><th scope="col">Passage</th><th scope="col" className="n">Keywords</th><th scope="col" className="n">Meaning</th><th scope="col" className="n">Merged</th><th scope="col" className="n">Reranked</th><th scope="col" className="n">Relevance</th><th scope="col">Reading</th></tr></thead><tbody>{rows.map((c) => <tr key={c.passage_id}><th scope="row"><button type="button" className="row-link" onClick={() => onOpen(c.passage_id)}>{short(c.title)}</button><small>{c.section}, {SOURCE_TEXT[c.source]}</small></th><td className="n">{c.bm25?.rank ?? "–"}</td><td className="n">{c.dense?.rank ?? "–"}</td><td className="n">{c.fused_rank}</td><td className="n">{c.rerank_rank ?? "–"}</td><td className="n">{c.relevance === null ? "–" : percent(c.relevance, 1)}</td><td>{c.read ? <small>supports {percent(c.read.entails)}, contradicts {percent(c.read.contradicts)}</small> : <small>not read</small>}</td></tr>)}</tbody></table></div>{!more && <button type="button" onClick={() => setMore(true)}>Show all {r.candidates.length}</button>}</>}
    </Tabs>
  );
}
