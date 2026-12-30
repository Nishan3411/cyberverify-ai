"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import type { Scene } from "~/scene/scene";
import type { Data } from "~/scene/world";
import { choose } from "./pick";

const BASE = process.env.NEXT_PUBLIC_BASE ?? "", LAST = 7;
const NAMES = ["OWASP", "MITRE CWE", "NIST SP 800-53", "NIST SP 800-218", "NIST SP 800-63B", "GSA HTTPS-Only"], EXAMPLES = ["A padlock icon in the browser means the site is safe.", "Password managers are a bad idea.", "TLS 1.2 is no longer secure."];
const stages: { title: string; text: React.ReactNode }[] = [
  { title: "It starts with one sentence.", text: "It is in many company policies. People repeat it, chatbots repeat it. Is it still true?" },
  { title: "Rare words say more.", text: "“User” stands in 1,785 passages, “forced” in 9. A keyword search gives the rare word more weight." },
  { title: "9,689 passages, six sources.", text: "Every card is one passage from OWASP, MITRE, NIST or the GSA. A coloured tab opens a new document. Nothing else is searched, and the web is not." },
  { title: "One search looks for the words.", text: <><i className="swatch word" />These 50 passages share words with the claim. That is fast and exact, and it misses everything that is said differently.</> },
  { title: "One looks for the meaning.", text: <><i className="swatch meaning" />Another 50 are close in meaning, even with other words. Both searches found 15 of them.</> },
  { title: "Five are read.", text: "One model puts the best 30 in order. Another reads the first five against the claim and marks the sentence that matters. Neither of them writes any text." },
  { title: "Refuted, by a sentence you can check.", text: "A change is right after a compromise. A fixed date is not. You get the passage, its document and a link to the original, because the model can be wrong and the quote cannot be made up." },
];

export function Story() {
  const root = useRef<HTMLDivElement>(null), canvas = useRef<HTMLCanvasElement>(null), names = useRef<HTMLDivElement>(null), field = useRef<HTMLFormElement>(null), scene = useRef<Scene>(undefined);
  const [mode, setMode] = useState<"wait" | "live" | "none">("wait"), [here, setHere] = useState(0), [text, setText] = useState("");

  useEffect(() => {
    const box = root.current!, cv = canvas.current!, calm = matchMedia("(prefers-reduced-motion: reduce)").matches;
    let gone = false, visible = true;
    const progress = () => { const r = box.getBoundingClientRect(); return Math.max(0, Math.min(1, -r.top / Math.max(1, r.height - innerHeight))) * LAST; };
    const update = () => { const p = progress(); setHere(Math.round(p)); scene.current?.set(p); };
    const run = () => scene.current?.run(visible && !document.hidden);
    const put = (e: HTMLElement | null | undefined, m: { x: number; y: number; show: number }) => { if (!e) return; e.style.opacity = String(m.show); e.style.visibility = m.show > 0.02 ? "visible" : "hidden"; if (m.show) e.style.transform = `translate(${m.x.toFixed(1)}px, ${m.y.toFixed(1)}px)`; };
    // The threads of the first screen begin at the right end of the claim box.
    const anchor = () => { const f = field.current!.getBoundingClientRect(), c = cv.getBoundingClientRect(), narrow = innerWidth < innerHeight * 0.95; return narrow ? { x: f.left + f.width / 2, y: f.top - c.top + f.height * 0.5 } : { x: f.right, y: f.top - c.top + f.height }; };
    const start = async () => {
      try {
        if (!document.createElement("canvas").getContext("webgl2")) throw new Error("no WebGL");
        const [{ createScene }, { default: archive }, { default: story }] = await Promise.all([import("~/scene/scene"), import("~/data/archive.json"), import("~/data/story.json")]);
        if (gone) return;
        const made = await createScene(cv, { archive, story } as unknown as Data, { still: calm, small: innerWidth < 760, anchor, onReady: () => setMode("live"), onFrame: (marks) => { const kids = names.current?.children; marks.forEach((m, i) => put(kids?.[i] as HTMLElement, { ...m, x: Math.max(70, Math.min(innerWidth - 70, m.x)) })); } });
        if (gone) { made.dispose(); return; }
        scene.current = made; made.resize(); made.set(progress(), true); run();
      } catch { if (!gone) setMode("none"); }
    };
    const idle = "requestIdleCallback" in window ? requestIdleCallback(() => void start(), { timeout: 1200 }) : setTimeout(() => void start(), 200);
    const seen = new IntersectionObserver(([e]) => { visible = !!e?.isIntersecting; run(); }, { rootMargin: "80px" }); seen.observe(box);
    const size = new ResizeObserver(() => { scene.current?.resize(); update(); }); size.observe(cv);
    const move = (e: PointerEvent) => { if (e.pointerType === "mouse") scene.current?.pointer((e.clientX / innerWidth) * 2 - 1, 1 - (e.clientY / innerHeight) * 2); };
    const lost = (e: Event) => { e.preventDefault(); setMode("none"); scene.current?.run(false); };
    addEventListener("scroll", update, { passive: true }); addEventListener("pointermove", move, { passive: true }); document.addEventListener("visibilitychange", run); cv.addEventListener("webglcontextlost", lost);
    update();
    return () => {
      gone = true; if ("cancelIdleCallback" in window) cancelIdleCallback(idle as number); else clearTimeout(idle);
      seen.disconnect(); size.disconnect(); removeEventListener("scroll", update); removeEventListener("pointermove", move); document.removeEventListener("visibilitychange", run); cv.removeEventListener("webglcontextlost", lost);
      scene.current?.dispose(); scene.current = undefined;
    };
  }, []);

  return (
    <div className="story" ref={root} data-story data-mode={mode} data-here={here}>
      <div className="stage">
        {mode === "none" && <img className="poster" src={`${BASE}/poster.webp`} alt="A long archive of white index cards. A few cards stand out, joined by fine threads." />}
        <canvas ref={canvas} aria-hidden="true" />
        <i className="veil" />
        <div className="names-3d" ref={names} aria-hidden="true">{NAMES.map((n) => <span key={n}><b>{n}</b></span>)}</div>
      </div>
      <section className="chapter hero">
        <h1>Security claims deserve evidence.</h1>
        <div>
          <p className="lede">CyberVerify takes a sentence about security, looks for it in 1,437 public documents, and shows you the passage that supports or contradicts it.</p>
          <form ref={field} className="hero-ask" onSubmit={(e: FormEvent) => { e.preventDefault(); choose(text.trim() || EXAMPLES[0]!); }}><label className="sr-only" htmlFor="hero-claim">A security claim</label><input id="hero-claim" className="words" value={text} maxLength={200} autoComplete="off" placeholder="What did you hear?" onChange={(e) => setText(e.target.value)} /><button type="submit" className="primary">Check it</button></form>
          <ul className="hero-examples">{EXAMPLES.map((x) => <li key={x}><button type="button" className="row-link words" onClick={() => choose(x)}>{x}</button></li>)}</ul>
        </div>
      </section>
      {stages.map((s, i) => <section className="chapter" key={s.title}><div><h2>{s.title}</h2><p>{s.text}</p>{i === LAST - 1 && <p className="after"><button type="button" className="primary" onClick={() => choose("Users should be forced to change their password every 90 days.")}>Read the whole result</button></p>}</div></section>)}
    </div>
  );
}
