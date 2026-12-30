"use client";

import Link from "next/link";
import { useEffect, useRef, useState } from "react";
import { type Doc, docOf, messageOf, once, type Stance } from "@/lib/api";
import { plural, short, SOURCE_TEXT } from "@/lib/labels";
import { Quoted } from "./marks";
import { Loading, Notice, useDesk } from "./ui";

/** Any sentence of a source can be checked as a claim: select it, and the offer appears. */
export function useSelection(box: React.RefObject<HTMLElement | null>) {
  const [spot, setSpot] = useState<{ text: string; x: number; y: number } | null>(null);
  useEffect(() => {
    const see = () => {
      const s = getSelection(), text = s?.toString().replace(/\s+/g, " ").trim() ?? "", node = s?.anchorNode;
      if (!s || !node || !box.current?.contains(node) || text.length < 12 || text.length > 400) { setSpot(null); return; }
      const r = s.getRangeAt(0).getBoundingClientRect(); setSpot({ text, x: Math.max(90, Math.min(innerWidth - 90, r.left + r.width / 2)), y: Math.max(60, r.top - 8) });
    };
    document.addEventListener("selectionchange", see); return () => document.removeEventListener("selectionchange", see);
  }, [box]);
  return spot && <Link className="check-this" href={`/?claim=${encodeURIComponent(spot.text)}&run=1`} style={{ left: spot.x, top: spot.y }} onClick={() => setTimeout(() => { getSelection()?.removeAllRanges(); dispatchEvent(new PopStateEvent("popstate")); }, 60)}>Check this sentence</Link>;
}

export function DocText({ doc, passage = "", quote = "", stance, scroll = true }: { doc: Doc; passage?: string; quote?: string; stance?: Stance; scroll?: boolean }) {
  const box = useRef<HTMLDivElement>(null), desk = useDesk(), offer = useSelection(box);
  useEffect(() => { if (passage && scroll) requestAnimationFrame(() => box.current?.querySelector("[data-here]")?.scrollIntoView({ block: "center" })); }, [passage, scroll]);
  return (
    <div className="doc-text" ref={box}>
      {doc.text.map((p, i) => (
        <section key={p.id} data-here={p.id === passage ? "" : undefined}>
          {doc.text[i - 1]?.section !== p.section && <h3>{p.section}</h3>}
          <p className="words"><Quoted text={p.text} quote={p.id === passage ? quote : ""} stance={stance} /></p>
          <button type="button" className="quiet" onClick={() => desk.keep({ clip: { passage_id: p.id, title: doc.title, section: p.section, text: p.text, url: p.url, source: doc.source } })}>Save passage</button>
        </section>
      ))}
      {offer}
    </div>
  );
}

/** The document behind a passage, beside whatever page is open. */
export function Reader({ passage, quote, stance, onClose }: { passage: string; quote: string; stance?: Stance; onClose: () => void }) {
  const [doc, setDoc] = useState<Doc | null>(null), [error, setError] = useState(""), box = useRef<HTMLElement>(null), id = docOf(passage);
  useEffect(() => { once<Doc>(`/documents/${encodeURIComponent(id)}`).then(setDoc, (e) => setError(messageOf(e))); const from = document.activeElement as HTMLElement | null; box.current?.focus({ preventScroll: true }); return () => from?.focus?.({ preventScroll: true }); }, [id]);
  return (
    <aside className="reader" aria-label="Source document" ref={box} tabIndex={-1}>
      <header><div>{doc && <><small>{SOURCE_TEXT[doc.source]}, {doc.version}</small><h2>{short(doc.title)}</h2></>}</div><button type="button" className="close" aria-label="Close the document" onClick={onClose}>×</button></header>
      {doc && <p className="reader-links"><Link href={`/library/?doc=${encodeURIComponent(id)}`}>Open in the library</Link><a href={doc.url} target="_blank" rel="noreferrer">Original</a><span>{plural(doc.passages, "passage")}</span></p>}
      <div className="scroll">{error ? <Notice tone="error"><p>{error}</p></Notice> : doc ? <DocText doc={doc} passage={passage.includes("#") ? passage : ""} quote={quote} stance={stance} /> : <Loading label="Opening the document" />}</div>
    </aside>
  );
}
