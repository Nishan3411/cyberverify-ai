// Everything that can be tested without a browser: input handling, the server address and the request.

export const DEFAULT_SERVER = "http://127.0.0.1:7250";
export const MAX_CLAIM = 400;
export const MAX_TEXT = 8000;

export const VERDICTS = {
  SUPPORTS: "Supported",
  REFUTES: "Refuted",
  NOT_ENOUGH_INFO: "Not enough evidence",
};
export const STANCES = { SUPPORTS: "Supports", REFUTES: "Contradicts", RELATED: "Related" };

export function cleanSelection(text) {
  return String(text ?? "").replace(/[ \t\u00a0]+/g, " ").replace(/\s*\n\s*/g, "\n").trim().slice(0, MAX_TEXT);
}

/** One sentence goes to /v1/verify. Anything longer is split into statements by the server. */
export function requestFor(text) {
  const sentences = text.split(/[.!?]["')\u201d]*\s+(?=[A-Z0-9"'(\u201c])|\n/).filter((part) => part.trim());
  return sentences.length <= 1 && text.length <= MAX_CLAIM
    ? { path: "/v1/verify", body: { claim: text } }
    : { path: "/v1/verify-text", body: { text, max_claims: 5 } };
}

/** The API key travels with every request, so plain HTTP is only accepted for this computer. */
export function normaliseServer(value) {
  let url;
  try {
    url = new URL(value.trim());
  } catch {
    throw new Error("Enter a full address, for example http://127.0.0.1:7250.");
  }
  const local = ["127.0.0.1", "localhost"].includes(url.hostname);
  if (url.protocol !== "https:" && !(url.protocol === "http:" && local)) {
    throw new Error("Use https:// for a server on another computer. Plain http would expose your API key.");
  }
  return url.origin;
}

export async function check(text, { server, key }, fetcher = fetch) {
  const claim = cleanSelection(text);
  if (!claim) throw new Error("Select or type a statement first.");
  if (!key) throw new Error("Add an API key in the settings first.");
  const { path, body } = requestFor(claim);
  let response;
  try {
    response = await fetcher(`${server}${path}`, {
      method: "POST",
      headers: { "Content-Type": "application/json", Authorization: `Bearer ${key}` },
      body: JSON.stringify(body),
      credentials: "omit",
    });
  } catch {
    throw new Error(`No answer from ${server}. Is CyberVerify running?`);
  }
  const data = await response.json().catch(() => null);
  if (response.status === 429) {
    throw new Error(`Rate limit reached. Try again in ${response.headers.get("Retry-After") ?? "a few"} seconds.`);
  }
  if (response.status === 401) throw new Error("The server did not accept the API key. Check it in the settings.");
  if (!response.ok || !data) throw new Error(data?.detail ?? `The server answered with status ${response.status}.`);
  return data.results ?? [data];
}

/** Near a tie between supporting and contradicting evidence, the conflict is the headline. */
export function summarise({ verdict, confidence, conflicting_evidence: conflicting }) {
  const name = VERDICTS[verdict] ?? verdict;
  const share = confidence > 0.99 ? "Over 99%" : `${Math.round(confidence * 100)}%`;
  if (conflicting && confidence < 0.6) {
    return { tone: "NOT_ENOUGH_INFO", title: "The sources conflict", detail: `Leans “${name.toLowerCase()}”, ${share}` };
  }
  return { tone: verdict, title: name, detail: `${share} confidence${conflicting ? ", but some passages disagree" : ""}` };
}

/** Links come from the server, so only web addresses may become clickable. */
export function safeLink(value) {
  try {
    const url = new URL(value);
    return url.protocol === "https:" ? value : null;
  } catch {
    return null;
  }
}
