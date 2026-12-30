"use client";

import { useEffect, useMemo, useRef, useState } from "react";
import { DocPick } from "@/components/doc-pick";
import { Head, Loading, Notice, Pick, Switch, useDesk, useQuery } from "@/components/ui";
import { type GraphData, messageOf, once, patient } from "@/lib/api";
import { place, type Spot } from "@/lib/layout";
import { plural, short, SOURCE_TEXT, SOURCES } from "@/lib/labels";

/** Each source has its own shape, so the map works without colour. */
function shape(g: CanvasRenderingContext2D, source: string, x: number, y: number, r: number) {
  g.beginPath();
  if (source === "cwe") g.rect(x - r * 0.85, y - r * 0.85, r * 1.7, r * 1.7);
  else if (source === "nist-800-53") { g.moveTo(x, y - r * 1.2); g.lineTo(x + r * 1.1, y + r * 0.8); g.lineTo(x - r * 1.1, y + r * 0.8); g.closePath(); }
  else if (source === "nist-800-63b" || source === "nist-800-218") { g.moveTo(x, y - r * 1.25); g.lineTo(x + r * 1.25, y); g.lineTo(x, y + r * 1.25); g.lineTo(x - r * 1.25, y); g.closePath(); }
  else g.arc(x, y, r, 0, 7);
}
/** Colour repeats what the shape says. */
const INK: Record<string, string> = { owasp: "--ink-2", cwe: "--series-1", "nist-800-53": "--series-3", "nist-800-218": "--series-4", "nist-800-63b": "--series-4", "gsa-https": "--ink-2" };
const GLYPH: Record<string, string> = { owasp: "circle", cwe: "square", "nist-800-53": "triangle", "nist-800-218": "diamond", "nist-800-63b": "diamond", "gsa-https": "circle" };

function Map({ data, spots, on, picked, show, onPick }: { data: GraphData; spots: { docs: Spot[]; topics: (Spot & { name: string; r: number; n: number })[] }; on: string[]; picked: number; show: (i: number) => boolean; onPick: (i: number) => void }) {
  const canvas = useRef<HTMLCanvasElement>(null), view = useRef({ x: 0, y: 0, k: 1, w: 0, h: 0 }), [hover, setHover] = useState(-1), draw = useRef(() => {}), lit = useMemo(() => new Set(on.map((id) => data.documents.findIndex((d) => d.id === id)).filter((i) => i >= 0)), [on, data]);
  const near = useMemo(() => data.links.filter((l) => l.a === picked || l.b === picked), [data, picked]);
  draw.current = () => {
    const c = canvas.current, g = c?.getContext("2d"); if (!c || !g) return;
    const css = getComputedStyle(document.documentElement), col = (n: string) => css.getPropertyValue(n).trim(), v = view.current, dpr = Math.min(2, devicePixelRatio), X = (x: number) => (x * v.k + v.x), Y = (y: number) => (y * v.k + v.y);
    g.setTransform(dpr, 0, 0, dpr, 0, 0); g.clearRect(0, 0, v.w, v.h);
    const r = Math.max(1.8, Math.min(9, 3.1 * v.k)), quiet = picked >= 0 || lit.size > 0, friends = new Set(near.flatMap((l) => [l.a, l.b]));
    if (!quiet || lit.size) { g.strokeStyle = col("--line"); g.lineWidth = 0.6; g.globalAlpha = quiet ? 0.35 : 0.7; g.beginPath(); for (const l of data.links) if (show(l.a) && show(l.b)) { const a = spots.docs[l.a]!, b = spots.docs[l.b]!; g.moveTo(X(a.x), Y(a.y)); g.lineTo(X(b.x), Y(b.y)); } g.stroke(); g.globalAlpha = 1; }
    for (const l of near) { const a = spots.docs[l.a]!, b = spots.docs[l.b]!; g.strokeStyle = l.mentions ? col("--ink") : col("--accent"); g.lineWidth = l.mentions ? 2 : 1.3; g.setLineDash(l.mentions ? [] : [5, 4]); g.beginPath(); g.moveTo(X(a.x), Y(a.y)); g.lineTo(X(b.x), Y(b.y)); g.stroke(); } g.setLineDash([]);
    data.documents.forEach((d, i) => {
      if (!show(i)) return; const p = spots.docs[i]!, x = X(p.x), y = Y(p.y); if (x < -20 || y < -20 || x > v.w + 20 || y > v.h + 20) return;
      const strong = i === picked || lit.has(i) || i === hover, dim = quiet && !strong && !friends.has(i);
      g.globalAlpha = dim ? 0.28 : 1; g.fillStyle = strong ? col("--ink") : col(INK[d.source] ?? "--ink-2"); shape(g, d.source, x, y, strong ? r * 1.7 : r); g.fill();
      if (strong) { g.strokeStyle = col("--mark-deep"); g.lineWidth = 5; g.stroke(); }
    });
    const boxes: number[][] = [];
    g.globalAlpha = 1; g.textAlign = "center"; g.lineJoin = "round"; const halo = (t: string, x: number, y: number, font: string, colour: string) => { g.font = font; g.strokeStyle = col("--page"); g.lineWidth = 5; g.strokeText(t, x, y); g.fillStyle = colour; g.fillText(t, x, y); };
    if (picked < 0 && !lit.size && v.k < 3.4) for (const t of spots.topics) { // the largest first: a label that would cover another one waits until you zoom in
      const size = v.w < 600 ? 12 : 14; g.font = `600 ${size}px "Geist Variable", sans-serif`; const w = g.measureText(t.name).width / 2 + 5, x = Math.max(w, Math.min(v.w - w, X(t.x))), y = Y(t.y - t.r) - 6;
      if (y < size || y > v.h || boxes.some((b) => Math.abs(b[0]! - x) < b[2]! + w && Math.abs(b[1]! - y) < size + 5)) continue; boxes.push([x, y, w]); halo(t.name, x, y, g.font, col("--ink"));
    }
    const named = new Set([...(picked >= 0 ? [picked, ...friends] : []), ...lit, ...(hover >= 0 ? [hover] : []), ...(v.k > 3.4 ? data.documents.map((_, i) => i).filter((i) => show(i)) : [])]);
    for (const i of [...named].sort((a, b) => Number(b === picked || b === hover) - Number(a === picked || a === hover))) { const p = spots.docs[i]!, x = X(p.x), y = Y(p.y) - r * 1.7 - 6; if (x < 0 || y < 0 || x > v.w || y > v.h) continue; let t = short(data.documents[i]!.title); if (t.length > 44) t = `${t.slice(0, 42)}…`; g.font = '500 13px "Geist Variable", sans-serif'; const w = g.measureText(t).width / 2 + 4, at = Math.max(w, Math.min(v.w - w, x)); if (boxes.some((b) => Math.abs(b[0]! - at) < b[2]! + w && Math.abs(b[1]! - y) < 17)) continue; boxes.push([at, y, w]); halo(t, at, y, `${i === picked ? 650 : 500} 13px "Geist Variable", sans-serif`, col("--ink")); }
  };
  const fit = (ids: number[]) => { const v = view.current, list = ids.length ? ids.map((i) => spots.docs[i]!) : spots.docs, xs = list.map((p) => p.x), ys = list.map((p) => p.y), x0 = Math.min(...xs), x1 = Math.max(...xs), y0 = Math.min(...ys), y1 = Math.max(...ys), k = Math.min(ids.length ? 2.6 : 9, (v.w - 60) / Math.max(1, x1 - x0), (v.h - 80) / Math.max(1, y1 - y0)); v.k = k; v.x = v.w / 2 - ((x0 + x1) / 2) * k; v.y = v.h / 2 + 8 - ((y0 + y1) / 2) * k; draw.current(); };
  const zoom = (by: number, x = view.current.w / 2, y = view.current.h / 2) => { const v = view.current, k = Math.max(0.25, Math.min(9, v.k * by)), f = k / v.k; v.x = x - (x - v.x) * f; v.y = y - (y - v.y) * f; v.k = k; draw.current(); };
  const wanted = useRef<number[]>([]); wanted.current = picked >= 0 ? [picked, ...near.flatMap((l) => [l.a, l.b])] : [...lit];
  useEffect(() => { const c = canvas.current!, o = new ResizeObserver(() => { const r = c.getBoundingClientRect(), dpr = Math.min(2, devicePixelRatio), first = !view.current.w; view.current.w = r.width; view.current.h = r.height; c.width = r.width * dpr; c.height = r.height * dpr; if (first) fit(wanted.current); else draw.current(); }); o.observe(c); const m = new MutationObserver(() => draw.current()); m.observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] }); void document.fonts.ready.then(() => draw.current()); const wheel = (e: WheelEvent) => { if (!e.ctrlKey && !e.metaKey) return; e.preventDefault(); const r2 = c.getBoundingClientRect(); zoom(Math.exp(-e.deltaY * 0.004), e.clientX - r2.left, e.clientY - r2.top); }; c.addEventListener("wheel", wheel, { passive: false }); return () => { o.disconnect(); m.disconnect(); c.removeEventListener("wheel", wheel); }; }, []); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => { if (!view.current.w) return; if (wanted.current.length) fit(wanted.current); else draw.current(); }, [picked, lit]); // eslint-disable-line react-hooks/exhaustive-deps
  useEffect(() => draw.current());
  const hit = (e: React.PointerEvent | React.MouseEvent) => { const r = canvas.current!.getBoundingClientRect(), v = view.current, x = (e.clientX - r.left - v.x) / v.k, y = (e.clientY - r.top - v.y) / v.k; let best = -1, d = (12 / v.k) ** 2; spots.docs.forEach((p, i) => { const q = (p.x - x) ** 2 + (p.y - y) ** 2; if (q < d && show(i)) { d = q; best = i; } }); return best; };
  const drag = useRef<{ x: number; y: number; far: boolean } | null>(null);
  return <div className="map"><canvas ref={canvas} tabIndex={0} role="img" aria-label={`Map of ${data.documents.length} documents in ${spots.topics.length} topics. The list view has the same documents and relations.`} onPointerDown={(e) => { drag.current = { x: e.clientX, y: e.clientY, far: false }; e.currentTarget.setPointerCapture(e.pointerId); }} onPointerMove={(e) => { const d = drag.current; if (d) { const v = view.current; if (Math.abs(e.clientX - d.x) + Math.abs(e.clientY - d.y) > 3) d.far = true; if (d.far) { v.x += e.clientX - d.x; v.y += e.clientY - d.y; d.x = e.clientX; d.y = e.clientY; draw.current(); } } else { const h = hit(e); if (h !== hover) setHover(h); } }} onPointerUp={(e) => { if (drag.current && !drag.current.far) onPick(hit(e)); drag.current = null; }} onPointerLeave={() => setHover(-1)} onKeyDown={(e) => { const v = view.current, m = { ArrowLeft: [60, 0], ArrowRight: [-60, 0], ArrowUp: [0, 60], ArrowDown: [0, -60] }[e.key]; if (m) { v.x += m[0]!; v.y += m[1]!; draw.current(); } else if (e.key === "+" || e.key === "=") zoom(1.3); else if (e.key === "-") zoom(1 / 1.3); else if (e.key === "0") fit([]); else return; e.preventDefault(); }} data-over={hover >= 0 ? "" : undefined} />
    <div className="map-tools"><button type="button" aria-label="Zoom in" onClick={() => zoom(1.4)}>+</button><button type="button" aria-label="Zoom out" onClick={() => zoom(1 / 1.4)}>−</button><button type="button" onClick={() => { onPick(-1); fit([]); }}>Whole map</button></div></div>;
}

export default function GraphPage() {
  const desk = useDesk(), [data, setData] = useState<GraphData | null>(null), [error, setError] = useState(""), [wait, setWait] = useState("Laying out the documents"), [doc, setDoc] = useQuery("doc"), [docs, setDocs] = useQuery("docs"), [source, setSource] = useQuery("source"), [view, setView] = useQuery("view", "map");
  useEffect(() => { patient(() => once<GraphData>("/graph"), setWait).then(setData, (e) => setError(messageOf(e))); }, []);
  const spots = useMemo(() => (data ? place(data, matchMedia("(max-width: 699px)").matches) : null), [data]), on = useMemo(() => (docs ? docs.split(",") : []), [docs]), picked = data ? data.documents.findIndex((d) => d.id === doc) : -1, d = data?.documents[picked];
  const links = useMemo(() => (data && picked >= 0 ? data.links.filter((l) => l.a === picked || l.b === picked).map((l) => ({ ...l, other: data.documents[l.a === picked ? l.b : l.a]! })).sort((a, b) => Number(!!b.mentions) - Number(!!a.mentions) || (b.similar ?? 0) - (a.similar ?? 0)) : []), [data, picked]);
  return (
    <>
      <Head title="Knowledge graph" actions={<Switch label="View" value={view} options={[["map", "Map"], ["list", "List"]]} onChange={setView} />}>{data ? <>{plural(data.documents.length, "document")}, grouped by topic. {plural(data.links.filter((l) => l.mentions).length, "link")} are explicit mentions of a CWE number. The rest join documents with similar text.</> : "Documents and how they relate."}</Head>
      {error && <Notice tone="error"><p>{error}</p></Notice>}
      {!data || !spots ? !error && <Loading label={wait} /> : <>
        <div className="filters"><DocPick label="Find a document" docs={data.documents} value={doc} onPick={setDoc} /><Pick label="Source" value={source} options={[["", "All sources"], ...SOURCES.map((s) => [s, SOURCE_TEXT[s]!] as [string, string])]} onChange={setSource} />{on.length > 0 && <p className="note">Showing the documents behind a claim. <button type="button" className="row-link" onClick={() => setDocs("")}>Clear</button></p>}</div>
        <div className="graph" data-view={view}>
          {view === "map" ? <Map data={data} spots={spots} on={on} picked={picked} show={(i) => !source || data.documents[i]!.source === source} onPick={(i) => setDoc(i < 0 ? "" : data.documents[i]!.id)} /> : <div className="table-scroll graph-list" tabIndex={0} role="region" aria-label="Documents by topic">{spots.topics.map((t) => <details key={t.name} open={d?.topic === t.name || undefined}><summary>{t.name}<span>{t.n}</span></summary><ul>{data.documents.filter((x) => x.topic === t.name && (!source || x.source === source)).map((x) => <li key={x.id}><button type="button" className="row-link" aria-current={x.id === doc} onClick={() => setDoc(x.id)}>{short(x.title)}</button><small>{SOURCE_TEXT[x.source]}</small></li>)}</ul></details>)}</div>}
          <aside aria-live="polite">{d ? <><h2>{short(d.title)}</h2><p className="note">{SOURCE_TEXT[d.source]}, {d.topic}, {plural(d.passages, "passage")}</p><div className="actions"><button type="button" className="primary" onClick={() => desk.read(d.id)}>Read</button><button type="button" onClick={() => setDoc("")}>Close</button></div><h3>{plural(links.length, "relation")}</h3><ul>{links.map((l) => <li key={l.other.id}><button type="button" className="row-link" onClick={() => setDoc(l.other.id)}>{short(l.other.title)}</button><small>{l.mentions ? "mentioned by number" : `similar text, ${l.similar!.toFixed(2)}`}</small></li>)}</ul></> : <><h2>How to read it</h2><ul className="key">{SOURCES.map((s) => <li key={s}><i className={GLYPH[s]} style={{ background: `var(${INK[s]})` }} aria-hidden="true" />{SOURCE_TEXT[s]}</li>)}</ul><p className="note"><b>Solid line:</b> one document names the other by its CWE number.</p><p className="note"><b>Dashed line:</b> the average embeddings are close. That does not mean the documents agree.</p><p className="note">Drag to move. Hold Ctrl or Cmd and scroll to zoom. Choose a mark to see its relations.</p></>}</aside>
        </div></>}
    </>
  );
}
