import type { Verdict } from "./api";

export const VERDICT_TEXT: Record<Verdict, string> = {
  SUPPORTS: "Supported",
  REFUTES: "Refuted",
  NOT_ENOUGH_INFO: "Not enough evidence",
};

export const STANCE_TEXT = { SUPPORTS: "Supports the claim", REFUTES: "Contradicts the claim", RELATED: "Related, does not settle it" };

export const SOURCE_TEXT: Record<string, string> = {
  owasp: "OWASP Cheat Sheets", cwe: "MITRE CWE", "nist-800-53": "NIST SP 800-53", "nist-800-218": "NIST SP 800-218",
  "nist-800-63b": "NIST SP 800-63B", "gsa-https": "GSA HTTPS-Only",
};

export const MODE_TEXT: Record<string, string> = {
  bm25: "BM25 only", dense: "Dense only", hybrid: "Hybrid (RRF)", "hybrid+rerank": "Hybrid + reranker",
  claim_only: "Claim text only, no evidence", majority: "Majority label", cited_passage: "Given the cited passage",
};

export const percent = (value: number, digits = 0): string => `${(value * 100).toFixed(digits)}%`;
