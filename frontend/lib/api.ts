export type Verdict = "SUPPORTS" | "REFUTES" | "NOT_ENOUGH_INFO";

export type Evidence = {
  passage_id: string; source: string; title: string; section: string;
  stance: "SUPPORTS" | "REFUTES" | "RELATED"; strength: number; relevance: number;
  quote: string; passage: string; url: string; quote_url: string; version: string; license: string;
};

export type Verification = {
  claim: string; verdict: Verdict; confidence: number; probabilities: Record<Verdict, number>;
  conflicting_evidence: boolean; explanation: string; evidence: Evidence[];
  timing_ms: { retrieval: number; reading: number; total: number };
};

export type SearchHit = {
  passage_id: string; source: string; title: string; section: string; text: string; url: string;
  version: string; license: string; score: number; bm25_rank: number | null; dense_rank: number | null;
};

export type Corpus = {
  sha256: string; passages: number; documents: number; mean_words: number;
  sources: {
    key: string; name: string; publisher: string; license: string; license_url: string; version: string;
    homepage: string; attribution: string; documents: number; passages: number;
  }[];
};

export type Interval = { value: number; low: number; high: number };
export type VerdictMetrics = {
  accuracy: Interval; macro_f1: Interval | null; confusion: number[][]; claims: number;
  per_class: Record<Verdict, { precision: number; recall: number; f1: number; support: number }>;
};
export type Bin = { lower: number; upper: number; count: number; confidence: number; accuracy: number };
export type CalibrationMetrics = { ece: Interval; brier: number; nll: number; mean_confidence: number; bins: Bin[]; temperature: number };
export type Agreement = {
  reviewed: number; total: number; kappa: number | null; agreement: number | null;
  system: { claims: number; accuracy: number; low: number; high: number } | null;
};
export type Split = "test" | "challenge" | "absolute";
export type Report = {
  run: { id: string; created_at: string; params: Record<string, unknown>; environment: Record<string, string | boolean> };
  benchmark: Record<"dev" | Split, Partial<Record<Verdict, number>> & { total: number }>;
  main_system: string; labels: Verdict[];
  retrieval: Record<Split, Record<string, Record<string, Interval>>>;
  verdicts: Record<"dev" | Split, Record<string, VerdictMetrics>>;
  significance: Record<Split, Record<string, { difference: number; p_value: number }>>;
  calibration: Record<Split, { before: CalibrationMetrics; after: CalibrationMetrics; risk_coverage: { coverage: number; accuracy: number }[] }>;
  by_kind: Record<Split, Record<string, { correct: number; total: number }>>;
  errors: { id: string; split: Split; claim: string; gold: Verdict; predicted: Verdict; confidence: number; kind: string; type: string }[];
  latency_ms: { claims: number; p50: number; p95: number };
  human_review: Agreement;
  model_selection: { claims: number; nli: { nli: string; premise: string; macro_f1: number; accuracy: number; seconds: number }[]; embedders: Record<string, Record<string, Interval>> } | null;
  runs: { id: string; kind: string; created_at: string; metrics: Record<string, number | string>; environment: Record<string, string | boolean> }[];
};

export type ApiKey = {
  id: number; name: string; prefix: string; rate_per_minute: number; created_at: string;
  revoked_at: string | null; requests: number; last_used: string | null;
};
export type ReviewRow = { id: string; claim: string; split: string; label: Verdict | null };
export type Reveal = {
  review: { label: Verdict; note: string; evidence_ok: boolean | null };
  proposed_label: Verdict; rationale: string; cited: { passage_id: string; quote: string; url: string }[];
};
export type ReviewItem = {
  id: string; claim: string; revealed: Reveal | null;
  passages: { id: string; source: string; title: string; section: string; text: string; url: string }[];
};

export class ApiError extends Error {
  constructor(message: string, readonly status: number, readonly retryAfter = 0) {
    super(message);
  }
}

export async function api<T>(path: string, init: { method?: string; body?: unknown; signal?: AbortSignal } = {}): Promise<T> {
  let response: Response;
  try {
    response = await fetch(`/api${path}`, {
      method: init.method ?? (init.body === undefined ? "GET" : "POST"),
      headers: init.body === undefined ? undefined : { "Content-Type": "application/json" },
      body: init.body === undefined ? undefined : JSON.stringify(init.body),
      signal: init.signal,
    });
  } catch (error) {
    if ((error as Error).name === "AbortError") throw error;
    throw new ApiError("The server did not answer. Check that CyberVerify is still running.", 0);
  }
  const data = (await response.json().catch(() => null)) as { detail?: string } | null;
  if (!response.ok) {
    const fallback = `The server answered with status ${response.status}.`;
    throw new ApiError(data?.detail ?? fallback, response.status, Number(response.headers.get("Retry-After") ?? 0));
  }
  return data as T;
}

export const messageOf = (error: unknown): string => (error instanceof Error ? error.message : "Something went wrong.");
