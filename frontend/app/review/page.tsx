"use client";

import { type FormEvent, useCallback, useEffect, useRef, useState } from "react";
import { OwnerGate } from "@/components/OwnerGate";
import { Highlighted, Loading, Notice, VerdictLabel } from "@/components/ui";
import { type Agreement, api, messageOf, type Reveal, type ReviewItem, type ReviewRow, type Verdict } from "@/lib/api";
import { percent, VERDICT_TEXT } from "@/lib/labels";

const LABELS: { value: Verdict; hint: string }[] = [
  { value: "SUPPORTS", hint: "A passage states or clearly implies the claim." },
  { value: "REFUTES", hint: "A passage contradicts the claim." },
  { value: "NOT_ENOUGH_INFO", hint: "No passage settles it, even if you know the answer." },
];

function Desk() {
  const [reviewer, setReviewer] = useState("owner");
  const [rows, setRows] = useState<ReviewRow[] | null>(null);
  const [agreement, setAgreement] = useState<Agreement | null>(null);
  const [current, setCurrent] = useState<string | null>(null);
  const [item, setItem] = useState<ReviewItem | null>(null);
  const [label, setLabel] = useState<Verdict | null>(null);
  const [note, setNote] = useState("");
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);

  const refresh = useCallback(async () => {
    const data = await api<{ claims: ReviewRow[]; agreement: Agreement }>(`/reviews?reviewer=${encodeURIComponent(reviewer)}`);
    setRows(data.claims);
    setAgreement(data.agreement);
    return data.claims;
  }, [reviewer]);

  useEffect(() => {
    refresh().then((claims) => setCurrent((id) => id ?? claims.find((c) => !c.label)?.id ?? claims[0]?.id ?? null), (problem) => setError(messageOf(problem)));
  }, [refresh]);

  const load = useCallback(() => {
    if (!current) return;
    setItem(null);
    setError("");
    api<ReviewItem>(`/reviews/${current}?reviewer=${encodeURIComponent(reviewer)}`).then((data) => {
      setItem(data);
      setLabel(data.revealed?.review.label ?? null);
      setNote(data.revealed?.review.note ?? "");
    }, (problem) => setError(messageOf(problem)));
  }, [current, reviewer]);
  useEffect(load, [load]);

  async function save(event: FormEvent) {
    event.preventDefault();
    if (!item || !label) return;
    setError("");
    try {
      const revealed = await api<Reveal>(`/reviews/${item.id}`, { method: "PUT", body: { reviewer, label, note } });
      setItem({ ...item, revealed });
      await refresh();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  function next() {
    const at = rows?.findIndex((r) => r.id === current) ?? -1;
    const following = [...(rows?.slice(at + 1) ?? []), ...(rows?.slice(0, at) ?? [])].find((r) => !r.label);
    if (following) setCurrent(following.id);
    heading.current?.focus();
  }

  const done = rows?.filter((r) => r.label).length ?? 0;
  const cited = item?.revealed?.cited ?? [];
  return (
    <div className="desk">
      <aside aria-label="Claims">
        <label htmlFor="reviewer">Reviewing as</label>
        <input id="reviewer" value={reviewer} maxLength={60} onChange={(e) => setReviewer(e.target.value || "owner")} />
        <p className="fine">{rows ? `${done} of ${rows.length} answered` : "Loading claims"}</p>
        {agreement?.kappa != null && <p className="fine">Agreement {percent(agreement.agreement ?? 0)}, kappa {agreement.kappa.toFixed(2)}</p>}
        <ol>
          {rows?.map((row) => (
            <li key={row.id}>
              <button type="button" aria-current={row.id === current} onClick={() => setCurrent(row.id)}>
                <span>{row.id}{row.label ? ", answered" : ""}</span>{row.claim}
              </button>
            </li>
          ))}
        </ol>
      </aside>
      <section aria-live="polite">
        {error && <Notice tone="error"><p>{error}</p><button type="button" onClick={load}>Try again</button></Notice>}
        {!item && !error && <Loading label="Collecting passages for this claim" />}
        {item && (
          <>
            <h2 ref={heading} tabIndex={-1} className="claim">{item.claim}</h2>
            <form onSubmit={save} className="ballot">
              <fieldset>
                <legend>Judging only by the passages below, is this claim</legend>
                {LABELS.map(({ value, hint }) => (
                  <label key={value} className={label === value ? "chosen" : undefined}>
                    <input type="radio" name="label" checked={label === value} onChange={() => setLabel(value)} />
                    <span><strong>{VERDICT_TEXT[value]}</strong><small>{hint}</small></span>
                  </label>
                ))}
              </fieldset>
              <label htmlFor="note">Note (optional)</label>
              <input id="note" value={note} maxLength={1000} onChange={(e) => setNote(e.target.value)} />
              <div className="composer-foot">
                <button className="primary" type="submit" disabled={!label}>{item.revealed ? "Change my answer" : "Save my answer"}</button>
                {item.revealed && <button type="button" onClick={next}>Next claim</button>}
              </div>
            </form>
            {item.revealed && (
              <div className="reveal">
                <p>The AI-written label is <VerdictLabel verdict={item.revealed.proposed_label} /> {item.revealed.proposed_label === item.revealed.review.label ? "You agree." : "You disagree. Both answers are kept."}</p>
                <p>{item.revealed.rationale}</p>
              </div>
            )}
            <ol className="hits">
              {item.passages.map((p) => (
                <li key={p.id}>
                  <p className="hit-title"><a href={p.url} target="_blank" rel="noreferrer">{p.title}, {p.section}</a></p>
                  <p className="hit-text"><Highlighted text={p.text} quote={cited.find((c) => c.passage_id === p.id)?.quote ?? ""} /></p>
                </li>
              ))}
            </ol>
          </>
        )}
      </section>
    </div>
  );
}

export default function ReviewPage() {
  return (
    <>
      <div className="page-head">
        <h1>Review the benchmark labels</h1>
        <p>The labels were written by an AI model. Judge each claim yourself first; the proposed label appears after you answer, so it cannot influence you.</p>
      </div>
      <OwnerGate purpose="Reviews are recorded for the owner of this server."><Desk /></OwnerGate>
    </>
  );
}
