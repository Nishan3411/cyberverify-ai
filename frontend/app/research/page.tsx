"use client";

import { type FormEvent, useMemo, useRef, useState } from "react";
import { Mark } from "@/components/marks";
import { Leaves, Ruling, useCitation } from "@/components/result";
import { Head, Loading, Notice, useDesk } from "@/components/ui";
import { api, ApiError, messageOf, patient, type Verification } from "@/lib/api";
import { headline, isClose, plural, report } from "@/lib/labels";
import { newProject, addClaim, remember, save, useStored } from "@/lib/store";

const SAMPLE = `Our new password rules

Users should be forced to change their password every 90 days. MD5 is a safe way to store passwords. Multi-factor authentication protects accounts even when a password has leaked. Did everybody enable it?

HTTPS guarantees that a website is trustworthy. Parameterized queries prevent SQL injection. Attackers sent 40 percent more phishing mails this spring.`;

/** Finds each checked statement in the original text, whatever its line breaks. */
function marked(text: string, results: Verification[]) {
  const spots = results.map((r, i) => { const m = new RegExp(r.claim.split(/\s+/).map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("\\s+")).exec(text); return m ? { from: m.index, to: m.index + m[0].length, i } : null; }).filter((s) => s !== null).sort((a, b) => a.from - b.from);
  const parts: { text: string; i: number | null }[] = []; let at = 0;
  for (const s of spots) { if (s.from < at) continue; if (s.from > at) parts.push({ text: text.slice(at, s.from), i: null }); parts.push({ text: text.slice(s.from, s.to), i: s.i }); at = s.to; }
  parts.push({ text: text.slice(at), i: null }); return parts;
}

export default function ResearchPage() {
  const desk = useDesk(), [draft, setDraft] = useStored("draft"), [done, setDone] = useState<{ text: string; results: Verification[] } | null>(null), [open, setOpen] = useState(0), [busy, setBusy] = useState(""), [error, setError] = useState(""), [at, cite, setAt] = useCitation(), out = useRef<HTMLElement>(null);
  const parts = useMemo(() => (done ? marked(done.text, done.results) : []), [done]), r = done?.results[open];
  async function check(event?: FormEvent) {
    event?.preventDefault(); setBusy("Checking each statement in turn. Up to 8 take about ten seconds."); setError(""); setDone(null); setOpen(0); setAt(0);
    try { const { results } = await patient(() => api<{ results: Verification[] }>("/verify-text", { body: { text: draft, max_claims: 8 } }), setBusy); results.slice().reverse().forEach(remember); setDone({ text: draft, results }); requestAnimationFrame(() => out.current?.focus({ preventScroll: true })); }
    catch (e) { setError(e instanceof ApiError ? e.message : messageOf(e)); }
    setBusy("");
  }
  const count = (f: (x: Verification) => boolean) => done?.results.filter(f).length ?? 0;
  return (
    <>
      <Head title="Check a whole text" actions={done && <><button type="button" onClick={() => setDone(null)}>Edit the text</button><button type="button" onClick={() => save("checked-text.md", report(done.results, "Checked text"), "text/markdown")}>Download report</button><button type="button" className="primary" onClick={() => { const name = done.text.trim().split("\n")[0]!.slice(0, 60), p = newProject(name); done.results.slice().reverse().forEach((x) => addClaim(p.id, { id: crypto.randomUUID?.() ?? String(Math.random()), at: new Date().toISOString(), result: x })); desk.say(`Saved as the project “${name}”.`); }}>Save as a project</button></>}>Paste a policy, an article or an answer from a chatbot. Every statement that can be checked is marked where it stands.</Head>
      {!done && <form className="manuscript-form" onSubmit={check}>
        <label className="field" htmlFor="text">Text</label>
        <textarea id="text" className="words" rows={14} maxLength={8000} required value={draft} disabled={!!busy} onChange={(e) => setDraft(e.target.value)} placeholder="Paste a text here" />
        <div className="claim-foot"><button type="submit" className="primary" disabled={!!busy || !draft.trim()}>{busy ? "Checking" : "Check the text"}</button><button type="button" disabled={!!busy} onClick={() => setDraft(SAMPLE)}>Use the sample text</button><span>{draft.length.toLocaleString("en")} of 8,000. The first 8 statements are checked.</span></div>
        <p className="note">Write general statements. A sentence about your own systems, such as “We hash passwords with bcrypt”, is not covered by any document, and its verdict means nothing.</p>
      </form>}
      {busy && <Loading label={busy} />}
      {error && <Notice tone="error" title="This could not be checked"><p>{error}</p><button type="button" onClick={() => void check()}>Try again</button></Notice>}
      {done && r && <section className="manuscript" ref={out} tabIndex={-1} aria-label="Checked text">
        <div>
          <p className="tally">{plural(done.results.length, "statement")} checked: {count((x) => !isClose(x) && x.verdict === "SUPPORTS")} supported, {count((x) => !isClose(x) && x.verdict === "REFUTES")} refuted, {count(isClose)} with conflicting sources, {count((x) => !isClose(x) && x.verdict === "NOT_ENOUGH_INFO")} without enough evidence. Questions, headings and fragments are skipped.</p>
          <div className="words manuscript-text">{parts.map((p, k) => p.i === null ? <span key={k}>{p.text}</span> : (() => { const x = done.results[p.i], of = isClose(x!) ? "CONFLICT" : x!.verdict; const choose = () => { setOpen(p.i!); setAt(0); requestAnimationFrame(() => { const n = document.querySelector(".manuscript-note"); if (n && n.getBoundingClientRect().top > innerHeight * 0.8) n.scrollIntoView(); }); }; // A real button cannot break across lines like the text around it.
            return <span role="button" tabIndex={0} key={k} className={`said is-${of}`} aria-pressed={p.i === open} aria-label={`${headline(x!)}: ${p.text}`} onClick={choose} onKeyDown={(e) => { if (e.key === "Enter" || e.key === " ") { e.preventDefault(); choose(); } }}>{p.text.replace(/\S+$/, "")}<span className="last">{/\S+$/.exec(p.text)?.[0]}<Mark of={of} size={16} /></span></span>; })())}</div>
        </div>
        <div className="manuscript-note" key={open}><Ruling r={r} at={at} onCite={cite}><div className="actions ruling-actions"><button type="button" onClick={() => desk.keep({ claim: { id: String(Math.random()), at: new Date().toISOString(), result: r } })}>Save to a project</button></div></Ruling><Leaves r={r} at={at} onOpen={(e) => desk.read(e.passage_id, e.quote, e.stance)} /></div>
      </section>}
    </>
  );
}
