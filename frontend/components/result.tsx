"use client";

import { type ReactNode, useEffect, useRef, useState } from "react";
import type { Evidence, Verification } from "@/lib/api";
import { headline, isClose, letter, percent, plural, short, SOURCE_TEXT, STANCE_TEXT, sure, VERDICT_TEXT, VERDICTS } from "@/lib/labels";
import { Mark, Quoted } from "./marks";

/** The explanation is a fixed pattern around verbatim quotes. The quotes are set as the words of others. */
const Explained = ({ text }: { text: string }) => <p className="explanation">{text.split(/(“[^”]{25,}”)/).map((t, i) => (i % 2 ? <q key={i} className="words">{t.slice(1, -1)}</q> : t))}</p>;

export function Odds({ p }: { p: Verification["probabilities"] }) {
  return <dl className="odds">{VERDICTS.map((v) => <div key={v}><dt>{VERDICT_TEXT[v]}</dt><dd><i className={`fill-${v}`} style={{ width: percent(p[v], 1) }} /><span>{percent(p[v])}</span></dd></div>)}</dl>;
}

/** What the program says: the ruling, how sure it is, and one line for each passage. */
export function Ruling({ r, at, onCite, children }: { r: Verification; at: number; onCite: (i: number) => void; children?: ReactNode }) {
  const close = isClose(r), none = r.verdict === "NOT_ENOUGH_INFO";
  return (
    <div className="ruling">
      <p className="words claim">{r.claim}</p>
      <h2 className={`is-${close ? "CONFLICT" : r.verdict}`}><Mark of={close ? "CONFLICT" : r.verdict} size={34} />{headline(r)}</h2>
      <p className="sure">{close ? <>It leans towards “{VERDICT_TEXT[r.verdict].toLowerCase()}” with <b>{sure(r.confidence)}</b>. That is too close to decide for you.</> : none ? <>None of the documents settles this. That is a result, and it does not mean that the claim is false.</> : <>Confidence <b>{sure(r.confidence)}</b>{r.conflicting_evidence ? ". Some passages say the opposite, so read both sides." : ". It tends to be too high, so read the evidence."}</>}</p>
      <Odds p={r.probabilities} />
      <Explained text={r.explanation} />
      <h3>{none ? "The closest passages" : `${plural(r.evidence.length, "passage")} read`}</h3>
      <ol className="cites">{r.evidence.map((e, i) => <li key={e.passage_id}><button type="button" aria-current={i === at ? "true" : undefined} onClick={() => onCite(i)}><span className="letter">[{letter(i)}]</span><Mark of={e.stance} size={15} /><span><b>{short(e.title)}</b><small>{e.section}</small></span></button></li>)}</ol>
      {children}
    </div>
  );
}

function Leaf({ e, i, on, onOpen }: { e: Evidence; i: number; on: boolean; onOpen?: (e: Evidence) => void }) {
  return (
    <li className="leaf" id={`leaf-${i}`} data-on={on ? "" : undefined}>
      <div className="margin"><span className="letter">[{letter(i)}]</span><Mark of={e.stance} size={20} /></div>
      <div>
        <p className={`stance is-${e.stance}`}>{STANCE_TEXT[e.stance][0]!.toUpperCase() + STANCE_TEXT[e.stance].slice(1)}<span title="Relevance of the passage times the probability of this stance">strength {e.strength < 0.005 ? "under 0.01" : e.strength.toFixed(2)}</span></p>
        <blockquote className="words" cite={e.url}><Quoted text={e.passage} quote={e.quote} stance={e.stance} /></blockquote>
        <p className="source"><b>{e.title}</b>, {e.section}<span>{SOURCE_TEXT[e.source] ?? e.source}, {e.version}, {e.license}</span></p>
        <p className="source-links"><a href={e.quote_url} target="_blank" rel="noreferrer">Original source</a>{onOpen && <button type="button" className="quiet" onClick={() => onOpen(e)}>Read in context</button>}</p>
      </div>
    </li>
  );
}
export const Leaves = ({ r, at, onOpen }: { r: Verification; at: number; onOpen?: (e: Evidence) => void }) => <ol className="leaves">{r.evidence.map((e, i) => <Leaf key={e.passage_id} e={e} i={i} on={i === at} onOpen={onOpen} />)}</ol>;

/** Choosing a citation brings its exact sentence into view and lights it up once. */
export function useCitation(): [number, (i: number) => void, (i: number) => void] {
  const [at, setAt] = useState(0), clear = useRef(0);
  useEffect(() => () => clearTimeout(clear.current), []);
  return [at, (i) => {
    setAt(i);
    const leaf = document.getElementById(`leaf-${i}`), mark = leaf?.querySelector("mark") ?? leaf;
    mark?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    leaf?.setAttribute("data-lit", ""); clearTimeout(clear.current); clear.current = window.setTimeout(() => leaf?.removeAttribute("data-lit"), 1600);
  }, setAt];
}
