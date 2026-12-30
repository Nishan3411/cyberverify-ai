"use client";

import { type KeyboardEvent, useEffect, useMemo, useState } from "react";
import { type DocCard, once } from "@/lib/api";
import { short, SOURCE_TEXT } from "@/lib/labels";

export function useDocs(): [DocCard[] | null, string] {
  const [docs, setDocs] = useState<DocCard[] | null>(null), [error, setError] = useState("");
  useEffect(() => { let t = 0; const ask = () => once<{ documents: DocCard[] }>("/documents").then((d) => { setDocs(d.documents); setError(""); }, (e: Error) => { setError(e.message); t = window.setTimeout(ask, 2000); }); void ask(); return () => clearTimeout(t); }, []);
  return [docs, error];
}
/** One of 1,437 documents, found by typing. */
export function DocPick({ label, docs, value, onPick }: { label: string; docs: DocCard[]; value: string; onPick: (id: string) => void }) {
  const chosen = docs.find((d) => d.id === value), [text, setText] = useState<string | null>(null), [at, setAt] = useState(0), id = label.replaceAll(" ", "-");
  const found = useMemo(() => { const w = (text ?? "").toLowerCase().split(/\s+/).filter(Boolean); return docs.filter((d) => w.every((x) => `${d.title} ${d.id}`.toLowerCase().includes(x))).slice(0, 40); }, [docs, text]);
  const take = (d?: DocCard) => { if (d) onPick(d.id); setText(null); };
  const key = (e: KeyboardEvent) => { if (e.key === "ArrowDown") { setText(text ?? ""); setAt(Math.min(at + 1, found.length - 1)); } else if (e.key === "ArrowUp") setAt(Math.max(at - 1, 0)); else if (e.key === "Enter" && text !== null) take(found[at]); else if (e.key === "Escape" && text !== null) { setText(null); e.stopPropagation(); } else return; e.preventDefault(); };
  return <div className="doc-pick"><label className="field">{label}<input role="combobox" aria-expanded={text !== null} aria-controls={`${id}-list`} aria-activedescendant={text !== null && found[at] ? `${id}-${at}` : undefined} autoComplete="off" value={text ?? (chosen ? short(chosen.title) : "")} placeholder="Type a title" onFocus={(e) => e.target.select()} onChange={(e) => { setText(e.target.value); setAt(0); }} onBlur={() => setTimeout(() => setText(null), 150)} onKeyDown={key} /></label>
    {text !== null && <ul id={`${id}-list`} role="listbox" aria-label={label}>{found.map((d, i) => <li key={d.id} id={`${id}-${i}`} role="option" aria-selected={i === at} onPointerDown={(e) => { e.preventDefault(); take(d); }}>{short(d.title)}<small>{SOURCE_TEXT[d.source]}</small></li>)}{!found.length && <li className="none">No title matches.</li>}</ul>}</div>;
}
