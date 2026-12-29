"use client";

import { type FormEvent, useEffect, useRef, useState } from "react";
import { Finding } from "@/components/Finding";
import { Loading, Notice } from "@/components/ui";
import { ApiError, api, messageOf, type Verification } from "@/lib/api";

const EXAMPLES = [
  "HTTPS guarantees that a website is trustworthy.",
  "Users should be forced to change their password every 90 days.",
  "Parameterized queries prevent SQL injection.",
  "The average ransomware payment doubled last year.",
];
const MAX_CLAIM = 400;
const MAX_TEXT = 8000;

export default function VerifyPage() {
  const [mode, setMode] = useState<"claim" | "text">("claim");
  const [text, setText] = useState("");
  const [results, setResults] = useState<Verification[]>([]);
  const [error, setError] = useState<ApiError | null>(null);
  const [busy, setBusy] = useState(false);
  const pending = useRef<AbortController | null>(null);
  const output = useRef<HTMLElement>(null);

  useEffect(() => {
    // A link may fill the box, but only the visitor can start a check.
    const claim = new URLSearchParams(window.location.search).get("claim");
    if (claim) setText(claim.slice(0, MAX_CLAIM));
    return () => pending.current?.abort();
  }, []);

  async function check(value: string, how = mode) {
    pending.current?.abort();
    const controller = new AbortController();
    pending.current = controller;
    setBusy(true);
    setError(null);
    setResults([]);
    try {
      const found =
        how === "claim"
          ? [await api<Verification>("/verify", { body: { claim: value }, signal: controller.signal })]
          : (await api<{ results: Verification[] }>("/verify-text", { body: { text: value, max_claims: 8 }, signal: controller.signal })).results;
      setResults(found);
      requestAnimationFrame(() => output.current?.focus());
    } catch (problem) {
      if ((problem as Error).name === "AbortError") return;
      setError(problem instanceof ApiError ? problem : new ApiError(messageOf(problem), 0));
    }
    if (pending.current === controller) setBusy(false);
  }

  function submit(event: FormEvent) {
    event.preventDefault();
    if (text.trim()) void check(text);
  }

  const limit = mode === "claim" ? MAX_CLAIM : MAX_TEXT;
  return (
    <>
      <div className="page-head">
        <h1>Is that security claim true?</h1>
        <p>
          Write a statement. CyberVerify looks for evidence in OWASP, MITRE and NIST documents and shows you the exact
          passage behind its verdict, or tells you that it found none.
        </p>
      </div>
      <form className="composer" onSubmit={submit}>
        <fieldset className="modes">
          <legend>What are you checking?</legend>
          {(["claim", "text"] as const).map((value) => (
            <label key={value}>
              <input type="radio" name="mode" checked={mode === value} onChange={() => setMode(value)} />
              {value === "claim" ? "One claim" : "A paragraph"}
            </label>
          ))}
        </fieldset>
        <label htmlFor="claim">{mode === "claim" ? "Claim" : "Paragraph, up to 8 statements are checked"}</label>
        <textarea
          id="claim" value={text} maxLength={limit} rows={mode === "claim" ? 2 : 6} required
          onChange={(event) => setText(event.target.value)}
          onKeyDown={(event) => {
            if (event.key === "Enter" && (mode === "claim" ? !event.shiftKey : event.metaKey || event.ctrlKey)) {
              event.preventDefault();
              event.currentTarget.form?.requestSubmit();
            }
          }}
        />
        <div className="composer-foot">
          <button className="primary" type="submit" disabled={busy || !text.trim()}>
            {busy ? "Checking" : mode === "claim" ? "Check claim" : "Check paragraph"}
          </button>
          <span className="count">{text.length} of {limit} characters</span>
        </div>
      </form>

      <section ref={output} tabIndex={-1} aria-live="polite" aria-busy={busy} className="results">
        {busy && <Loading label={mode === "claim" ? "Finding passages and reading them" : "Checking each statement in turn"} />}
        {error && (
          <Notice tone="error" title="This could not be checked">
            <p>{error.message}</p>
            {error.status === 503 && <button type="button" onClick={() => void check(text)}>Try again</button>}
          </Notice>
        )}
        {results.map((result) => <Finding key={result.claim} result={result} />)}
        {!busy && !error && !results.length && (
          <div className="examples">
            <h2>Try one of these</h2>
            <ul>
              {EXAMPLES.map((example) => (
                <li key={example}>
                  <button type="button" onClick={() => { setMode("claim"); setText(example); void check(example, "claim"); }}>
                    {example}
                  </button>
                </li>
              ))}
            </ul>
          </div>
        )}
      </section>
    </>
  );
}
