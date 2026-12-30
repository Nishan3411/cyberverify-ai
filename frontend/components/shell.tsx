"use client";

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { type KeyboardEvent, type ReactNode, useCallback, useEffect, useMemo, useRef, useState } from "react";
import { type About, api, type DocCard, once, type Stance } from "@/lib/api";
import { plural, short, SOURCE_TEXT } from "@/lib/labels";
import { CONTENTS, PAGES } from "@/lib/pages";
import { addClaim, addClip, type Clip, newProject, type Past, peek, useStored } from "@/lib/store";
import { Logo, Mark } from "./marks";
import { Reader } from "./reader";
import { DeskContext, Dialog } from "./ui";

const same = (a: string, b: string) => a.replace(/\/$/, "") === b.replace(/\/$/, "");

/** Finds pages, documents and earlier claims. A sentence can be checked straight away. */
function Palette({ onClose }: { onClose: () => void }) {
  const router = useRouter(), [text, setText] = useState(""), [at, setAt] = useState(0), [docs, setDocs] = useState<DocCard[]>([]);
  useEffect(() => { once<{ documents: DocCard[] }>("/documents").then((d) => setDocs(d.documents), () => {}); }, []);
  const found = useMemo(() => {
    const q = text.trim().toLowerCase(), has = (s: string) => q.split(/\s+/).every((w) => s.toLowerCase().includes(w)), out: { group: string; name: string; note: string; go: string }[] = [];
    if (q.length >= 12 && q.includes(" ")) out.push({ group: "Check", name: text.trim(), note: "Check this claim", go: `/?claim=${encodeURIComponent(text.trim())}&run=1` });
    PAGES.filter((p) => has(`${p.name} ${p.about} ${p.part}`)).slice(0, q ? 5 : 13).forEach((p) => out.push({ group: "Pages", name: p.name, note: p.about, go: p.href }));
    if (q.length > 1) docs.filter((d) => has(`${d.title} ${d.id}`)).slice(0, 7).forEach((d) => out.push({ group: "Documents", name: short(d.title), note: SOURCE_TEXT[d.source] ?? d.source, go: `/library/?doc=${encodeURIComponent(d.id)}` }));
    if (q.length > 1) peek("history").filter((p) => has(p.result.claim)).slice(0, 5).forEach((p) => out.push({ group: "Checked before", name: p.result.claim, note: "", go: `/?past=${p.id}` }));
    return out;
  }, [text, docs]);
  const go = (to: string) => { onClose(); if (same(to.split("?")[0]!, location.pathname)) { history.pushState(null, "", to); dispatchEvent(new PopStateEvent("popstate")); } else router.push(to); };
  const key = (e: KeyboardEvent) => { if (e.key === "ArrowDown") setAt((at + 1) % Math.max(1, found.length)); else if (e.key === "ArrowUp") setAt((at - 1 + found.length) % Math.max(1, found.length)); else if (e.key === "Enter" && found[at]) go(found[at].go); else return; e.preventDefault(); };
  useEffect(() => { document.getElementById(`hit-${at}`)?.scrollIntoView({ block: "nearest" }); }, [at]);
  return (
    <Dialog title="Search" onClose={onClose}>
      <input className="palette-input" role="combobox" aria-expanded="true" aria-controls="hits" aria-activedescendant={found[at] ? `hit-${at}` : undefined} aria-label="Page, document or claim" placeholder="Page, document or claim" autoFocus value={text} onChange={(e) => { setText(e.target.value); setAt(0); }} onKeyDown={key} />
      <ul id="hits" role="listbox" aria-label="Results" className="palette-hits">{found.map((f, i) => <li key={f.group + f.go} id={`hit-${i}`} role="option" aria-selected={i === at} onPointerMove={() => setAt(i)} onClick={() => go(f.go)}>{found[i - 1]?.group !== f.group && <small>{f.group}</small>}<b className={f.group === "Check" || f.group === "Checked before" ? "words" : undefined}>{f.name}</b><span>{f.note}</span></li>)}</ul>
      {!found.length && <p className="note">Nothing found. A full sentence can be checked as a claim.</p>}
    </Dialog>
  );
}

function Keep({ what, onClose, say }: { what: { claim: Past } | { clip: Clip }; onClose: () => void; say: (t: string) => void }) {
  const [projects] = useStored("projects"), [name, setName] = useState("");
  const add = (pid: string, to: string) => { if ("claim" in what) addClaim(pid, what.claim); else addClip(pid, what.clip); say(`Saved to “${to}”.`); onClose(); };
  return (
    <Dialog title={"claim" in what ? "Save this claim" : "Save this passage"} onClose={onClose}>
      <p className="words quote">{"claim" in what ? what.claim.result.claim : `${what.clip.text.slice(0, 180)}${what.clip.text.length > 180 ? " …" : ""}`}</p>
      {projects.length > 0 && <ul className="choices">{projects.map((p) => <li key={p.id}><button type="button" onClick={() => add(p.id, p.name)}><b>{p.name}</b><span>{plural(p.claims.length, "claim")}, {plural(p.clips.length, "passage")}</span></button></li>)}</ul>}
      <form className="inline" onSubmit={(e) => { e.preventDefault(); const n = name.trim(); if (n) add(newProject(n).id, n); }}><label className="field">New project<input value={name} maxLength={80} required autoFocus={!projects.length} onChange={(e) => setName(e.target.value)} placeholder="Password policy" /></label><button className="primary" type="submit">Create and save</button></form>
      <p className="note">Projects are stored in this browser only.</p>
    </Dialog>
  );
}

function Status() {
  const [state, setState] = useState<About["state"] | "gone">("ready");
  useEffect(() => { let t = 0, off = false; const ask = () => api<About>("/about").then((a) => a.state, () => "gone" as const).then((s) => { if (off) return; setState(s); t = window.setTimeout(ask, s === "ready" ? 60000 : 2000); }); void ask(); return () => { off = true; clearTimeout(t); }; }, []);
  return state === "ready" ? null : <p className="status" role="status">{state === "loading" ? "The models are loading. This takes a few seconds." : state === "failed" ? "The models could not be loaded. The server log has the reason." : "The server does not answer."}</p>;
}

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname(), here = PAGES.find((p) => same(p.href, path)), [prefs, setPrefs] = useStored("prefs");
  const [open, setOpen] = useState(false), [find, setFind] = useState(false), [reading, setReading] = useState<{ passage: string; quote: string; stance?: Stance } | null>(null), [keeping, setKeeping] = useState<{ claim: Past } | { clip: Clip } | null>(null);
  const [toast, setToast] = useState<{ text: string; action?: { name: string; run: () => void } } | null>(null), timer = useRef(0);
  const say = useCallback((text: string, action?: { name: string; run: () => void }) => { setToast({ text, action }); clearTimeout(timer.current); timer.current = window.setTimeout(() => setToast(null), action ? 9000 : 4500); }, []);
  const desk = useMemo(() => ({ read: (passage: string, quote = "", stance?: Stance) => setReading({ passage, quote, stance }), say, keep: setKeeping }), [say]);
  useEffect(() => { setOpen(false); setReading(null); }, [path]);
  useEffect(() => {
    const d = document.documentElement, dark = matchMedia("(prefers-color-scheme: dark)"), set = () => { if (prefs.theme === "dark" || (prefs.theme === "system" && dark.matches)) d.dataset.theme = "dark"; else delete d.dataset.theme; };
    set(); if (prefs.size === "large") d.dataset.size = "large"; else delete d.dataset.size; if (prefs.contents) delete d.dataset.contents; else d.dataset.contents = "hidden";
    dark.addEventListener("change", set); return () => dark.removeEventListener("change", set);
  }, [prefs]);
  useEffect(() => { const key = (e: globalThis.KeyboardEvent) => { if ((e.metaKey || e.ctrlKey) && e.key.toLowerCase() === "k") { e.preventDefault(); setFind(true); } if (e.key === "Escape" && !document.querySelector("dialog[open]")) { setReading(null); setOpen(false); } }; addEventListener("keydown", key); return () => removeEventListener("keydown", key); }, []);
  const toggle = () => (matchMedia("(max-width: 959px)").matches ? setOpen(!open) : setPrefs({ ...prefs, contents: !prefs.contents }));
  return (
    <DeskContext value={desk}>
      <a className="skip" href="#main">Skip to content</a>
      <header className="top">
        <button type="button" className="contents-button" aria-label="Contents" aria-expanded={open || prefs.contents} aria-controls="contents" onClick={toggle}><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><path d="M3 5h14M3 10h9M3 15h12" /></svg><span>Contents</span></button>
        <Link className="brand" href="/"><Logo />CyberVerify</Link>
        <nav aria-label="Breadcrumb" className="crumbs">{here && <><span>{here.part}</span><b aria-current="page">{here.name}</b></>}</nav>
        <button type="button" className="find" onClick={() => setFind(true)} aria-label="Search pages, documents and claims"><span>Search</span><kbd>⌘K</kbd></button>
      </header>
      <div className="frame">
        <nav id="contents" className="contents" aria-label="Contents" data-open={open || undefined}>
          {CONTENTS.map((c) => <section key={c.part}><h2>{c.part}</h2><ul>{c.pages.map((p) => <li key={p.href}><Link href={p.href} aria-current={same(p.href, path) ? "page" : undefined}>{p.name}</Link></li>)}</ul></section>)}
          <p>Verdicts say what the indexed documents say. They are not security advice.</p>
        </nav>
        <main id="main" tabIndex={-1}><Status />{children}</main>
        {reading && <Reader key={reading.passage} passage={reading.passage} quote={reading.quote} stance={reading.stance} onClose={() => setReading(null)} />}
      </div>
      {find && <Palette onClose={() => setFind(false)} />}
      {keeping && <Keep what={keeping} say={say} onClose={() => setKeeping(null)} />}
      <div className="toast" role="status" data-on={toast ? "" : undefined}>{toast && <><Mark of="SUPPORTS" size={15} /><span>{toast.text}</span>{toast.action && <button type="button" onClick={() => { toast.action!.run(); setToast(null); }}>{toast.action.name}</button>}</>}</div>
    </DeskContext>
  );
}
