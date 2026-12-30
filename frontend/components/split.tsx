"use client";

import { type CSSProperties, type KeyboardEvent, type PointerEvent, type ReactNode, useRef } from "react";
import { useStored } from "@/lib/store";

/** Two columns with a line between them that can be dragged or moved with the arrow keys. */
export function Split({ left, right }: { left: ReactNode; right: ReactNode }) {
  const [prefs, setPrefs] = useStored("prefs"), box = useRef<HTMLDivElement>(null);
  const set = (v: number) => setPrefs({ ...prefs, split: Math.max(30, Math.min(62, Math.round(v))) });
  const drag = (e: PointerEvent) => { if (e.buttons !== 1) return; const r = box.current!.getBoundingClientRect(); set(((e.clientX - r.left) / r.width) * 100); };
  const key = (e: KeyboardEvent) => { const by = { ArrowLeft: -2, ArrowRight: 2 }[e.key]; if (by) { e.preventDefault(); set(prefs.split + by); } };
  return <div className="split" ref={box} style={{ "--split": `${prefs.split}%` } as CSSProperties}><div>{left}</div><div role="separator" aria-orientation="vertical" aria-label="Width of the two columns" aria-valuenow={prefs.split} aria-valuemin={30} aria-valuemax={62} tabIndex={0} onPointerDown={(e) => e.currentTarget.setPointerCapture(e.pointerId)} onPointerMove={drag} onKeyDown={key} onDoubleClick={() => set(44)} /><div>{right}</div></div>;
}
