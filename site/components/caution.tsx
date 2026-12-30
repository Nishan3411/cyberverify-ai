"use client";

import { useState } from "react";
import { Mark } from "@/components/marks";
import data from "~/data/caution.json";

type Row = [string, string, number, number];
const rows = data.claims as unknown as Row[], STEPS = 120, value = (n: number) => 10 ** (-4 + (n / STEPS) * 4), START = Math.round(((Math.log10(data.abstain) + 4) / 4) * STEPS);
/** The rule of the app: the strongest side wins, unless both are weaker than the threshold. */
const verdict = ([, , s, r]: Row, t: number) => (Math.max(s, r) < t ? "NOT_ENOUGH_INFO" : s >= r ? "SUPPORTS" : "REFUTES");
const outcome = (row: Row, t: number) => { const v = verdict(row, t), ok = v === row[1]; return v === "NOT_ENOUGH_INFO" ? (ok ? "rightly-silent" : "silent") : ok ? "right" : "wrong"; };
const order = [...rows].sort((a, b) => Math.max(a[2], a[3]) - Math.max(b[2], b[3]));

export function Caution() {
  const [n, setN] = useState(START), t = n === START ? data.abstain : value(n), all = order.map((r) => outcome(r, t)), count = (k: string) => all.filter((x) => x === k).length, right = count("right") + count("rightly-silent");
  return (
    <section className="caution" id="caution" aria-labelledby="caution-title">
      <div><h2 id="caution-title">“Not enough evidence” is an answer.</h2><p className="lede">A verdict needs a passage that is strong enough. How strong? Ask for too little, and it answers things nobody wrote down. Ask for too much, and it stops answering.</p></div>
      <div className="caution-try">
        <label htmlFor="caution">Strength that a verdict needs <output htmlFor="caution">{t < 0.01 ? t.toFixed(4) : t.toFixed(2)}</output></label>
        <input id="caution" type="range" min={0} max={STEPS} value={n} onChange={(e) => setN(Number(e.target.value))} aria-valuetext={`${t.toFixed(4)}, ${right} of ${rows.length} right`} />
        <p className="ends"><span>answers everything</span><button type="button" className="quiet" onClick={() => setN(START)} disabled={n === START}>Back to the setting in use</button><span>hardly answers</span></p>
        <div className="grid-188" role="img" aria-label={`${count("right")} right verdicts, ${count("wrong")} wrong verdicts, ${count("rightly-silent")} times rightly not enough evidence, ${count("silent")} times silent although the documents have an answer`}>{all.map((k, i) => <i key={i} data-k={k}>{k === "wrong" ? <Mark of="REFUTES" size={14} /> : k === "right" ? <Mark of="SUPPORTS" size={14} /> : <Mark of="NOT_ENOUGH_INFO" size={14} />}</i>)}</div>
        <dl><div><dt><i data-k="right"><Mark of="SUPPORTS" size={14} /></i>right verdict</dt><dd>{count("right")}</dd></div><div><dt><i data-k="wrong"><Mark of="REFUTES" size={14} /></i>wrong verdict</dt><dd>{count("wrong")}</dd></div><div><dt><i data-k="rightly-silent"><Mark of="NOT_ENOUGH_INFO" size={14} /></i>rightly undecided</dt><dd>{count("rightly-silent")}</dd></div><div><dt><i data-k="silent"><Mark of="NOT_ENOUGH_INFO" size={14} /></i>undecided, but there is an answer</dt><dd>{count("silent")}</dd></div></dl>
        <p className="note">{rows.length} claims that were not used to choose the setting, sorted by the strength of their best passage. An AI model wrote the claims and their labels, and no person has verified them.</p>
      </div>
    </section>
  );
}
