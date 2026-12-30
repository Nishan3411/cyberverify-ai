"use client";

import Link from "next/link";
import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { Details } from "@/components/inspection";
import { Leaves, Ruling, useCitation } from "@/components/result";
import { Split } from "@/components/split";
import { Loading, Menu, Notice, useDesk } from "@/components/ui";
import { ApiError, api, type Inspection, messageOf, patient, type Verification } from "@/lib/api";
import { docOf } from "@/lib/api";
import { plural, report } from "@/lib/labels";
import { type Past, peek, remember, save, useStored, when } from "@/lib/store";

const EXAMPLES: [string, string][] = [
  ["Users should be forced to change their password every 90 days.", "Old advice"],
  ["HTTPS guarantees that a website is trustworthy.", "The sources disagree"],
  ["Parameterized queries prevent SQL injection.", "Well documented"],
  ["The average ransomware payment doubled last year.", "Nothing to find"],
];

export default function CheckPage() {
  const desk = useDesk(), [text, setText] = useState(""), [past, setPast] = useState<Past | null>(null), [error, setError] = useState<ApiError | null>(null), [busy, setBusy] = useState("");
  const [seen, setSeen] = useState<Inspection | null>(null), [seenError, setSeenError] = useState(""), [prefs, setPrefs] = useStored("prefs"), [history_] = useStored("history"), [at, cite, setAt] = useCitation();
  const work = useRef<AbortController | null>(null), out = useRef<HTMLElement>(null), box = useRef<HTMLTextAreaElement>(null);
  const result = past?.result ?? null;

  const check = useCallback(async (claim: string) => {
    work.current?.abort(); const c = (work.current = new AbortController());
    setText(claim); setBusy("Finding passages and reading them"); setError(null); setPast(null); setSeen(null); setSeenError(""); setAt(0);
    try {
      const r = await patient(() => api<Verification>("/verify", { body: { claim }, signal: c.signal }), (m) => setBusy(m));
      const p = remember(r); if (c.signal.aborted) return;
      setPast(p); setText(r.claim); window.history.replaceState(window.history.state, "", `/?claim=${encodeURIComponent(r.claim)}`);
      requestAnimationFrame(() => out.current?.focus({ preventScroll: true }));
    } catch (e) { if ((e as Error).name === "AbortError") return; setError(e instanceof ApiError ? e : new ApiError(messageOf(e), 0)); }
    if (work.current === c) setBusy("");
  }, [setAt]);

  useEffect(() => {
    // A link from another site may fill the box, but only a person can start a check. `run` is added by links inside the app.
    const load = () => {
      const q = new URLSearchParams(location.search), old = q.get("past"), claim = q.get("claim")?.slice(0, 400);
      if (old) { const p = peek("history").find((h) => h.id === old) ?? peek("projects").flatMap((x) => x.claims).find((h) => h.id === old); if (p) { work.current?.abort(); setBusy(""); setError(null); setSeen(null); setSeenError(""); setAt(0); setPast(p); setText(p.result.claim); } return; }
      if (!claim) return;
      if (q.get("run") && (document.referrer === "" || document.referrer.startsWith(location.origin))) void check(claim); else setText(claim);
    };
    load(); addEventListener("popstate", load); return () => { removeEventListener("popstate", load); work.current?.abort(); };
  }, [check, setAt]);
  useEffect(() => {
    if (!prefs.details || !result || seen?.claim === result.claim) return;
    let off = false; api<Inspection>("/inspect", { body: { claim: result.claim } }).then((r) => { if (!off) setSeen(r); }, (e) => { if (!off) setSeenError(messageOf(e)); });
    return () => { off = true; };
  }, [prefs.details, result, seen]);
  useEffect(() => { const b = box.current; if (b) { b.style.height = "auto"; b.style.height = `${b.scrollHeight}px`; } }, [text, result, busy]);

  useEffect(() => { // the column gets narrower when a document opens beside it
    const b = box.current!; let w = b.clientWidth; const o = new ResizeObserver(() => { if (b.clientWidth === w) return; w = b.clientWidth; b.style.height = "auto"; b.style.height = `${b.scrollHeight}px`; });
    o.observe(b); return () => o.disconnect();
  }, []);

  const submit = (e: FormEvent) => { e.preventDefault(); if (text.trim()) void check(text); };
  const docs = result ? [...new Set(result.evidence.map((e) => docOf(e.passage_id)))].join(",") : "";
  return (
    <div className="check-page" data-has={result ? "" : undefined}>
      <form className="claim-form" onSubmit={submit}>
        <h1>{result || busy ? <label htmlFor="claim">Claim</label> : <label htmlFor="claim">Write down a security claim</label>}</h1>
        <textarea id="claim" ref={box} className="words" value={text} maxLength={400} rows={1} required placeholder="Passwords should expire every 90 days." onChange={(e) => setText(e.target.value)} onKeyDown={(e) => { if (e.key === "Enter" && !e.shiftKey) { e.preventDefault(); e.currentTarget.form?.requestSubmit(); } }} />
        <div className="claim-foot"><button className="primary" type="submit" disabled={!!busy || !text.trim() || text === result?.claim}>{busy ? "Checking" : "Check it"}</button>{result && <button type="button" onClick={() => { setPast(null); setText(""); window.history.replaceState(null, "", "/"); box.current?.focus(); }}>New claim</button>}<Link href="/research/">Check a whole text instead</Link><span>{text.length > 300 ? `${text.length} of 400` : ""}</span></div>
      </form>
      <section ref={out} tabIndex={-1} aria-label="Result" aria-live="polite" aria-busy={!!busy} className="outcome">
        {busy && <Loading label={busy} />}
        {error && <Notice tone="error" title="This could not be checked"><p>{error.message}</p>{(error.status === 503 || error.status === 0 || error.status === 429) && <button type="button" onClick={() => void check(text)}>Try again</button>}</Notice>}
        {result && past && <>
          <Split
            left={<Ruling r={result} at={at} onCite={cite}>
              <div className="actions ruling-actions"><button type="button" onClick={() => desk.keep({ claim: past })}>Save to a project</button><button type="button" onClick={() => void navigator.clipboard.writeText(report([result], "One checked claim")).then(() => desk.say("Copied with quotes and sources."), () => desk.say("The browser blocked copying."))}>Copy with sources</button><Menu label="More about this result" items={[["Show in the graph", () => { location.href = `/graph/?docs=${encodeURIComponent(docs)}`; }], ["Search for more evidence", () => { location.href = `/search/?q=${encodeURIComponent(result.claim)}`; }], ["Download as Markdown", () => save("claim.md", report([result], "One checked claim"), "text/markdown")], ["Download as JSON", () => save("claim.json", JSON.stringify(result, null, 2), "application/json")]]} /></div>
              <p className="note">Checked {when(past.at)} in {(result.timing_ms.total / 1000).toFixed(1)} s.</p>
            </Ruling>}
            right={<Leaves r={result} at={at} onOpen={(e) => desk.read(e.passage_id, e.quote, e.stance)} />} />
          <section className="how" aria-label="How this was found">
            <button type="button" className="how-toggle" aria-expanded={prefs.details} onClick={() => { setSeenError(""); setPrefs({ ...prefs, details: !prefs.details }); }}><i aria-hidden="true" />How this was found</button>
            {prefs.details && (seenError ? <Notice tone="error"><p>{seenError}</p></Notice> : seen ? <Details r={seen} onOpen={(id) => desk.read(id)} /> : <Loading label="Running all four search methods" />)}
          </section>
        </>}
        {!busy && !error && !result && <div className="start">
          <section><h2>Four to begin with</h2><ul className="examples">{EXAMPLES.map(([c, n]) => <li key={c}><button type="button" onClick={() => void check(c)}><span className="words">{c}</span><small>{n}</small></button></li>)}</ul></section>
          {history_.length > 0 && <section><h2>Checked last</h2><ul className="examples">{history_.slice(0, 4).map((p) => <li key={p.id}><button type="button" onClick={() => { setPast(p); setText(p.result.claim); setAt(0); }}><span className="words">{p.result.claim}</span><small>{when(p.at)}</small></button></li>)}</ul></section>}
          <section className="what"><h2>What happens</h2><p>Two searches go through 9,689 passages from OWASP, MITRE and NIST. A model reads the five best against your sentence. You get one of three answers and the sentence that decided it.</p><p>No text is generated, so a quote cannot be invented. The reading can still be wrong. On everyday wording it was right for {plural(36, "claim")} of 45, with labels that no person has verified. <Link href="/evaluation/">See how often it is right</Link></p></section>
        </div>}
      </section>
    </div>
  );
}
