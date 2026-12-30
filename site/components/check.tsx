"use client";

import { type FormEvent, type KeyboardEvent, useEffect, useMemo, useRef, useState } from "react";
import { Mark, VerdictLabel } from "@/components/marks";
import { Leaves, Ruling, useCitation } from "@/components/result";
import type { Mode, Verdict, Verification } from "@/lib/api";
import { isClose, MODE_TEXT, MODES, sure, VERDICT_TEXT } from "@/lib/labels";
import { CHOOSE } from "./pick";

interface Known { label: Verdict | null; why: string | null; modes: Record<Mode, [Verdict, number]>; r: Verification }
const words = (t: string) => t.toLowerCase().replace(/[^a-z0-9 ]+/g, " ").split(" ").filter((w) => w.length > 2 && !["the", "are", "that", "their", "and", "for", "should", "with", "not", "can"].includes(w)).map((w) => w.replace(/(?:ing|ed|es|s)$/, ""));

/** Choose one of the recorded claims, and see it with the parts that the app itself uses. */
export function Check({ titles, count }: { titles: string[]; count: number }) {
  const [all, setAll] = useState<Known[]>([]), [text, setText] = useState(titles[0]!), [shown, setShown] = useState(titles[0]!), [open, setOpen] = useState(false), [on, setOn] = useState(0), [said, setSaid] = useState(""), [at, cite, setAt] = useCitation(), box = useRef<HTMLElement>(null), typed = useRef(false);
  const load = useRef<() => void>(() => {});
  load.current = () => { if (!all.length) void import("~/data/claims.json").then((m) => setAll(m.default as unknown as Known[])); };
  useEffect(() => { const o = new IntersectionObserver(([e]) => { if (e?.isIntersecting) { load.current(); o.disconnect(); } }, { rootMargin: "1200px" }); o.observe(box.current!); return () => o.disconnect(); }, []);
  const found = useMemo(() => {
    if (!typed.current) return titles.map((t) => ({ t, score: 1 }));
    const q = words(text); return titles.map((t) => { const w = words(t), hit = q.filter((x) => w.some((y) => y === x || (x.length > 3 && y.startsWith(x)))).length; return { t, score: q.length ? hit / Math.sqrt(q.length * w.length) : 0 }; }).filter((x) => x.score > 0.2).sort((a, b) => b.score - a.score);
  }, [text, titles]);
  const take = (t: string, note = "") => { load.current(); typed.current = false; setText(t); setShown(t); setSaid(note); setOpen(false); setOn(0); setAt(0); };
  const ask = (t: string) => {
    const same = titles.find((x) => x.toLowerCase().replace(/\W/g, "") === t.toLowerCase().replace(/\W/g, "")); if (same) { take(same); return; }
    typed.current = true; const q = words(t), best = titles.map((x) => { const w = words(x), hit = q.filter((y) => w.includes(y)).length; return { x, score: q.length ? hit / Math.sqrt(q.length * w.length) : 0 }; }).sort((a, b) => b.score - a.score)[0]!;
    if (best.score >= 0.34) take(best.x, `“${t}” is not among the recorded claims. This is the closest one. The app checks any sentence.`);
    else { setText(t); setOpen(false); setSaid(`There is no recorded result close to “${t}”. This page has ${count} real results from the app. Any other sentence needs the app itself, because its models run on your own computer.`); }
  };
  const askRef = useRef(ask); askRef.current = ask;
  useEffect(() => { const f = (e: Event) => askRef.current((e as CustomEvent<string>).detail); addEventListener(CHOOSE, f); return () => removeEventListener(CHOOSE, f); }, []);
  const key = (e: KeyboardEvent) => { if (e.key === "ArrowDown") { if (open) setOn(Math.min(on + 1, found.length - 1)); else setOpen(true); } else if (e.key === "ArrowUp") setOn(Math.max(0, on - 1)); else if (e.key === "Escape") setOpen(false); else if (e.key === "Enter" && open && found[on] && (on > 0 || !typed.current)) take(found[on]!.t); else return; e.preventDefault(); };
  useEffect(() => { if (open) document.getElementById(`claim-${on}`)?.scrollIntoView({ block: "nearest" }); }, [on, open]);
  const k = all.find((x) => x.r.claim === shown), differ = k && MODES.filter((m) => k.modes[m][0] !== k.r.verdict).length;
  return (
    <section className="check" id="check" ref={box} aria-labelledby="check-title">
      <header><h2 id="check-title">Try one.</h2><p>{count} claims with the answers that the app really gave, right and wrong. {count - 4} of them were written the way people say such things.</p></header>
      <form className="ask" role="search" onSubmit={(e: FormEvent) => { e.preventDefault(); ask(text.trim()); }}>
        <label className="sr-only" htmlFor="claim">A security claim</label>
        <input id="claim" className="words" role="combobox" aria-expanded={open} aria-controls="claims" aria-autocomplete="list" aria-activedescendant={open && found[on] ? `claim-${on}` : undefined} autoComplete="off" maxLength={200} value={text} onChange={(e) => { typed.current = true; setText(e.target.value); setOpen(true); setOn(0); }} onFocus={(e) => { e.target.select(); setOpen(true); }} onBlur={() => setTimeout(() => setOpen(false), 150)} onKeyDown={key} />
        <button type="submit" className="primary">Check it</button>
        {open && <ul id="claims" role="listbox" aria-label="Recorded claims">{found.map((f, i) => <li key={f.t} id={`claim-${i}`} role="option" aria-selected={i === on} className="words" onPointerDown={(e) => { e.preventDefault(); take(f.t); }}>{f.t}</li>)}{!found.length && <li className="none">No recorded claim has these words. Press Enter for more.</li>}</ul>}
      </form>
      <p className="said-back" role="status">{said}</p>
      <div className="check-out" aria-busy={!k}>
        {k && <>
          <div className="check-left"><Ruling r={k.r} at={at} onCite={cite} />
            {k.label && k.label !== k.r.verdict && <div className="wrong"><h3>This verdict is probably wrong</h3><p>The benchmark label is “{VERDICT_TEXT[k.label].toLowerCase()}”. {k.why}</p></div>}
            <h3>The same claim with each search method</h3><ul className="four">{MODES.map((m) => <li key={m}><span>{MODE_TEXT[m]}</span><VerdictLabel verdict={k.modes[m][0]} /><b>{sure(k.modes[m][1])}</b></li>)}</ul><p className="note">{differ ? "What the search finds decides what can be read. That is why the app shows its search." : isClose(k.r) ? "All four lean the same way, and the sources still disagree." : "All four agree on this one."}</p></div>
          <Leaves r={k.r} at={at} />
        </>}
        {!k && <p className="note"><Mark of="RELATED" /> Loading the recorded results</p>}
      </div>
    </section>
  );
}
