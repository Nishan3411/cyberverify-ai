import type { ReactNode } from "react";
import type { Verdict } from "@/lib/api";
import { VERDICT_TEXT } from "@/lib/labels";

/** Shape and colour both carry the verdict, so it survives greyscale and colour blindness. */
export function VerdictMark({ verdict, size = 18 }: { verdict: Verdict | "RELATED"; size?: number }) {
  const shape = {
    SUPPORTS: <path d="M4 10.500 8.200 15 16 5.500" />,
    REFUTES: <path d="M5 5l10 10M15 5 5 15" />,
    NOT_ENOUGH_INFO: <path d="M4 10h12" />,
    RELATED: <circle cx="10" cy="10" r="3.500" />,
  }[verdict];
  return (
    <svg className={`mark mark-${verdict}`} viewBox="0 0 20 20" width={size} height={size} aria-hidden="true">
      {shape}
    </svg>
  );
}

export function VerdictLabel({ verdict }: { verdict: Verdict }) {
  return (
    <span className={`verdict-label tone-${verdict}`}>
      <VerdictMark verdict={verdict} size={14} />
      {VERDICT_TEXT[verdict]}
    </span>
  );
}

export function Notice({ tone = "info", title, children }: { tone?: "info" | "error"; title?: string; children: ReactNode }) {
  return (
    <div className={`notice notice-${tone}`} role={tone === "error" ? "alert" : undefined}>
      {title && <strong>{title}</strong>}
      <div>{children}</div>
    </div>
  );
}

export function Loading({ label }: { label: string }) {
  return (
    <div className="loading" role="status">
      <span className="bar" aria-hidden="true" />
      <p>{label}</p>
    </div>
  );
}

/** Passage text with the quoted sentence highlighted. */
export function Highlighted({ text, quote }: { text: string; quote: string }) {
  const start = quote ? text.indexOf(quote) : -1;
  if (start < 0) return <>{text}</>;
  return (
    <>
      {text.slice(0, start)}
      <mark>{quote}</mark>
      {text.slice(start + quote.length)}
    </>
  );
}
