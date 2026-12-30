import type { Stance, Verdict } from "@/lib/api";
import { VERDICT_TEXT } from "@/lib/labels";

/** A citation bracket around a tick. */
export const Logo = ({ size = 28 }: { size?: number }) => <svg className="logo" viewBox="0 0 32 32" width={size} height={size} aria-hidden="true"><path className="b" d="M11 4H4v24h7M21 4h7v24h-7" /><path className="t" d="m9.500 16.500 4.800 5L23 10.500" /></svg>;

const SHAPES = {
  SUPPORTS: <path d="M3.500 10.500 8 15.200 16.500 5" />, REFUTES: <path d="M4.500 4.500l11 11M15.500 4.500l-11 11" />,
  NOT_ENOUGH_INFO: <path d="M3 10h4M8.500 10h3M13 10h4" />, RELATED: <circle cx="10" cy="10" r="4" />, CONFLICT: <path d="M3 6.500h11l-3-3M17 13.500H6l3 3" />,
};
/** Shape and colour both carry the verdict, so it survives greyscale and colour blindness. */
export const Mark = ({ of, size = 18 }: { of: Verdict | Stance | "CONFLICT"; size?: number }) => <svg className={`mark is-${of}`} viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">{SHAPES[of]}</svg>;
export const VerdictLabel = ({ verdict, close = false }: { verdict: Verdict; close?: boolean }) => <span className={`verdict is-${close ? "CONFLICT" : verdict}`}><Mark of={close ? "CONFLICT" : verdict} size={15} />{close ? "Sources conflict" : VERDICT_TEXT[verdict]}</span>;

/** Text of a source with the quoted sentence marked. */
export function Quoted({ text, quote, stance = "SUPPORTS", id }: { text: string; quote: string; stance?: Stance; id?: string }) {
  const at = quote ? text.indexOf(quote) : -1, block = (t: string, first: boolean, last: boolean) => t.split("\n").map((line, i, all) => <span key={i}>{(i > 0 || first) && line.startsWith("- ") ? <span className="item">{line.slice(2)}</span> : line}{i < all.length - 1 || !last ? (i < all.length - 1 && !line.startsWith("- ") && !all[i + 1]!.startsWith("- ") ? <br /> : "") : ""}</span>);
  if (at < 0) return <>{block(text, true, true)}</>;
  const before = text.slice(0, at), inItem = /(^|\n)- $/.test(before);
  return <>{block(inItem ? before.replace(/\n?- $/, "") : before, true, false)}{inItem ? <span className="item"><mark id={id} className={`q-${stance}`}>{quote}</mark></span> : <mark id={id} className={`q-${stance}`}>{quote}</mark>}{block(text.slice(at + quote.length), false, true)}</>;
}
