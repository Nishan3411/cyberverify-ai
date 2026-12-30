import type { Evidence, Mode, Verdict, Verification } from "./api";

export const VERDICT_TEXT: Record<Verdict, string> = { SUPPORTS: "Supported", REFUTES: "Refuted", NOT_ENOUGH_INFO: "Not enough evidence" };
export const VERDICTS: Verdict[] = ["SUPPORTS", "REFUTES", "NOT_ENOUGH_INFO"];
export const STANCE_TEXT = { SUPPORTS: "supports the claim", REFUTES: "contradicts the claim", RELATED: "related, settles nothing" };
export const SOURCE_TEXT: Record<string, string> = {
  owasp: "OWASP Cheat Sheets", cwe: "MITRE CWE", "nist-800-53": "NIST SP 800-53", "nist-800-218": "NIST SP 800-218", "nist-800-63b": "NIST SP 800-63B", "gsa-https": "GSA HTTPS-Only",
};
export const SOURCES = Object.keys(SOURCE_TEXT);
export const MODES: Mode[] = ["bm25", "dense", "hybrid", "hybrid+rerank"];
export const MODE_TEXT: Record<string, string> = {
  bm25: "Keywords (BM25)", dense: "Meaning (embeddings)", hybrid: "Both, merged by rank", "hybrid+rerank": "Both, then reranked",
  claim_only: "Claim text only, no evidence", majority: "Majority label", cited_passage: "Given the cited passage",
};
export const percent = (value: number, digits = 0): string => `${(value * 100).toFixed(digits)}%`;
export const sure = (value: number): string => (value > 0.99 ? "over 99%" : percent(value));
export const letter = (i: number): string => String.fromCharCode(65 + i);
export const plural = (n: number, one: string, many = `${one}s`): string => `${n.toLocaleString("en")} ${n === 1 ? one : many}`;
/** Titles repeat the publisher, which stands next to them anyway. */
export const short = (title: string): string => title.replace(/^NIST SP 800-53 Rev\. 5: |^NIST SP 800-63B-4: |^NIST SP 800-218: | Cheat Sheet$/g, "");

/** Below this, both sides are close to a tie, so the conflict is the headline and not the verdict. */
const CLOSE_CALL = 0.6;
export const isClose = (r: Verification): boolean => r.conflicting_evidence && r.confidence < CLOSE_CALL;
export const headline = (r: Verification): string => (isClose(r) ? "The sources conflict" : VERDICT_TEXT[r.verdict]);
export const cite = (e: Evidence): string => `${e.title}, ${e.section} (${e.version}). ${e.url}`;

export function report(results: Verification[], title: string, notes = ""): string {
  const out = [`# ${title}`, "", ...(notes.trim() ? [notes.trim(), ""] : [])];
  for (const r of results) {
    out.push(`## ${r.claim}`, "", `**${headline(r)}**${isClose(r) ? `, leaning towards ${VERDICT_TEXT[r.verdict].toLowerCase()}` : ""}, confidence ${sure(r.confidence)}`, "");
    r.evidence.forEach((e, i) => { if (e.stance !== "RELATED" || r.verdict === "NOT_ENOUGH_INFO") out.push(`> ${e.quote.replaceAll("\n", "\n> ")}`, ">", `> [${letter(i)}] ${STANCE_TEXT[e.stance]}: ${cite(e)}`, ""); });
  }
  out.push("---", "", "Made with CyberVerify AI. Verdicts describe what the indexed documents say. They come from a model whose benchmark labels have not been verified by people, and they are not security advice.", "");
  return out.join("\n");
}
export function csv(rows: (string | number | null | undefined)[][]): string {
  // A leading apostrophe keeps spreadsheets from running a cell as a formula.
  return rows.map((r) => r.map((c) => { const t = String(c ?? ""), safe = /^[=+\-@\t]/.test(t) ? `'${t}` : t; return /[",\n]/.test(safe) ? `"${safe.replaceAll('"', '""')}"` : safe; }).join(",")).join("\r\n");
}
/** List items of a source are stored with a hyphen. */
export const bullets = (text: string) => text.replace(/^- /gm, "• ");
