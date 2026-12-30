"use client";

import { type FormEvent, useEffect, useMemo, useState } from "react";
import { Head, Loading, Notice, Switch, useDesk, useQuery } from "@/components/ui";
import { api, messageOf, type Mode, patient, type SearchHit } from "@/lib/api";
import { MODE_TEXT, MODES, plural, short, SOURCE_TEXT } from "@/lib/labels";

type Found = Record<string, SearchHit[]>;
const TRY = ["how to store passwords", "session cookie flags", "CWE-89", "stop brute force logins"];
const SHORT: Record<Mode, string> = { bm25: "Keywords", dense: "Meaning", hybrid: "Merged", "hybrid+rerank": "Reranked" };

/** Marks the words of the query. For orientation only: the search by meaning does not need them. */
function Hit({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  return <>{text.split(new RegExp(`(\\b(?:${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})\\w*)`, "gi")).map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</>;
}

export default function SearchPage() {
  const desk = useDesk(), [asked, setAsked] = useQuery("q"), [mode, setMode] = useQuery("mode", "hybrid+rerank"), [view, setView] = useQuery("view", "list"), [text, setText] = useState(""), [found, setFound] = useState<Found>({}), [busy, setBusy] = useState(""), [error, setError] = useState(""), [off, setOff] = useState<string[]>([]);
  const wanted = useMemo(() => (view === "side" ? MODES : [mode as Mode]), [view, mode]), key = (m: string) => `${m}\n${asked}`;
  useEffect(() => { setText(asked); }, [asked]);
  useEffect(() => {
    const missing = wanted.filter((m) => !found[`${m}\n${asked}`]); if (asked.trim().length < 2 || !missing.length) return;
    let gone = false; setBusy("Searching"); setError("");
    void (async () => { try { for (const m of missing) { const r = await patient(() => api<{ hits: SearchHit[] }>("/search", { body: { query: asked.slice(0, 400), k: 20, mode: m } }), setBusy); if (gone) return; setFound((f) => ({ ...f, [`${m}\n${asked}`]: r.hits })); } } catch (e) { if (!gone) setError(messageOf(e)); } if (!gone) setBusy(""); })();
    return () => { gone = true; };
  }, [asked, wanted]); // eslint-disable-line react-hooks/exhaustive-deps
  const words = asked.toLowerCase().split(/[^\w-]+/).filter((w) => w.length > 3), hits = found[key(mode)] ?? [], sources = [...new Set(hits.map((h) => h.source))], shown = hits.filter((h) => !off.includes(h.source));
  const best = found[key("hybrid+rerank")]?.slice(0, 5).map((h) => h.passage_id) ?? [];
  return (
    <>
      <Head title="Evidence" actions={asked && <Switch label="View" value={view} options={[["list", "One method"], ["side", "All four side by side"]]} onChange={setView} />}>Search the passages directly, without a verdict.</Head>
      <form className="searchline" role="search" onSubmit={(e: FormEvent) => { e.preventDefault(); setOff([]); setAsked(text.trim()); }}><label className="sr-only" htmlFor="q">Search all passages</label><input id="q" type="search" className="words" value={text} minLength={2} maxLength={400} required placeholder="A question, a phrase or an identifier" onChange={(e) => setText(e.target.value)} /><button type="submit" className="primary">Search</button></form>
      {!asked && <ul className="tries">{TRY.map((t) => <li key={t}><button type="button" className="row-link words" onClick={() => setAsked(t)}>{t}</button></li>)}</ul>}
      {error && <Notice tone="error"><p>{error}</p></Notice>}
      {asked && view === "list" && <div className="results">
        <aside><fieldset><legend>Search method</legend>{MODES.map((m) => <label key={m}><input type="radio" name="mode" checked={mode === m} onChange={() => setMode(m)} />{MODE_TEXT[m]}</label>)}</fieldset>{sources.length > 1 && <fieldset><legend>Source</legend>{sources.map((s) => <label key={s}><input type="checkbox" checked={!off.includes(s)} onChange={() => setOff(off.includes(s) ? off.filter((x) => x !== s) : [...off, s])} />{SOURCE_TEXT[s]}<span>{hits.filter((h) => h.source === s).length}</span></label>)}</fieldset>}</aside>
        <div aria-live="polite" aria-busy={!!busy}>{busy && !hits.length ? <Loading label={busy} /> : <><p className="note">{shown.length ? `The ${shown.length} best passages` : "No passage to show"}{off.length ? " from the chosen sources" : ""}</p><ol className="hits">{shown.map((h) => <li key={h.passage_id}><h2><button type="button" className="row-link" onClick={() => desk.read(h.passage_id)}>{short(h.title)}</button></h2><p className="where">{h.section}<span>{SOURCE_TEXT[h.source]}</span></p><p className="words"><Hit text={h.text.replaceAll("\n- ", " • ")} words={words} /></p><p className="ranks"><span>Keywords: {h.bm25_rank ? `rank ${h.bm25_rank}` : mode === "dense" ? "not used" : "not in the first 50"}</span><span>Meaning: {h.dense_rank ? `rank ${h.dense_rank}` : mode === "bm25" ? "not used" : "not in the first 50"}</span><button type="button" className="quiet" onClick={() => desk.keep({ clip: { passage_id: h.passage_id, title: h.title, section: h.section, text: h.text, url: h.url, source: h.source } })}>Save passage</button></p></li>)}</ol></>}</div>
      </div>}
      {asked && view === "side" && <><p className="note">The first ten of each method. A tick marks the five that the reranked search puts first.</p><div className="columns">{MODES.map((m) => <section key={m}><h2>{SHORT[m]}</h2>{found[key(m)] ? <ol>{found[key(m)]!.slice(0, 10).map((h) => <li key={h.passage_id} data-best={best.includes(h.passage_id) ? "" : undefined}><button type="button" className="row-link" onClick={() => desk.read(h.passage_id)}>{short(h.title)}</button><small>{h.section}</small></li>)}</ol> : <Loading label="Searching" />}</section>)}</div></>}
    </>
  );
}
