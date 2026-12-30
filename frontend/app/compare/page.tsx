"use client";

import { useEffect, useState } from "react";
import { DocPick, useDocs } from "@/components/doc-pick";
import { Empty, Head, Loading, Notice, useDesk, useQuery } from "@/components/ui";
import { api, type Comparison, messageOf } from "@/lib/api";
import { bullets, plural, short, SOURCE_TEXT } from "@/lib/labels";

const PAIRS: [string, string, string][] = [
  ["owasp:Password_Storage_Cheat_Sheet", "nist-800-63b:passwords", "Storing passwords, by OWASP and by NIST"],
  ["owasp:Session_Management_Cheat_Sheet", "nist-800-63b:session", "Sessions, by OWASP and by NIST"],
  ["cwe:79", "owasp:Cross_Site_Scripting_Prevention_Cheat_Sheet", "Cross-site scripting: the weakness and the defence"],
];
export default function ComparePage() {
  const desk = useDesk(), [docs, waiting] = useDocs(), [left, setLeft] = useQuery("left"), [right, setRight] = useQuery("right"), [c, setC] = useState<Comparison | null>(null), [error, setError] = useState("");
  useEffect(() => { setC(null); setError(""); if (!left || !right) return; let off = false; api<Comparison>("/compare", { body: { left, right } }).then((r) => { if (!off) setC(r); }, (e) => { if (!off) setError(messageOf(e)); }); return () => { off = true; }; }, [left, right]);
  const text = (d: Comparison["left"], id: string) => d.text.find((p) => p.id === id)!;
  return (
    <>
      <Head title="Two documents side by side">Each row pairs two passages that are close in meaning. Whether they agree is for you to read, because closeness does not say so.</Head>
      {!docs ? <Loading label={waiting || "Loading the catalogue"} /> : <div className="pickers"><DocPick label="First document" docs={docs} value={left} onPick={setLeft} /><button type="button" onClick={() => { setLeft(right); setRight(left); }} disabled={!left && !right}>Swap</button><DocPick label="Second document" docs={docs} value={right} onPick={setRight} /></div>}
      {docs && (!left || !right) && <section className="block"><h2>Good pairs to start with</h2><ul className="examples">{PAIRS.map(([a, b, n]) => <li key={n}><button type="button" onClick={() => { setLeft(a); setRight(b); }}><span>{n}</span></button></li>)}</ul></section>}
      {error && <Notice tone="error"><p>{error}</p></Notice>}
      {left && right && !c && !error && <Loading label="Comparing every passage of one with every passage of the other" />}
      {c && <>
        <p className="note">{plural(c.pairs.length, "pair")} from {c.left.passages} and {c.right.passages} passages. Similarity of the whole documents: {c.overall.toFixed(2)}.</p>
        <div className="pairs"><header><h2>{short(c.left.title)}<small>{SOURCE_TEXT[c.left.source]}</small></h2><h2>{short(c.right.title)}<small>{SOURCE_TEXT[c.right.source]}</small></h2></header>
          {c.pairs.map((p) => { const a = text(c.left, p.left), b = text(c.right, p.right); return <article key={p.left}>{[a, b].map((x) => <div key={x.id}><h3>{x.section}</h3><p className="words">{bullets(x.text)}</p><button type="button" className="quiet" onClick={() => desk.read(x.id)}>Read in context</button></div>)}<span title="Similarity of the two passages">{p.score.toFixed(2)}</span></article>; })}</div>
        {!c.pairs.length && <Empty title="Nothing close enough"><p>No two passages of these documents reach a similarity of 0.60.</p></Empty>}
      </>}
    </>
  );
}
