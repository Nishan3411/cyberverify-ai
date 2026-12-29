"use client";

import type { Evidence, Verdict, Verification } from "@/lib/api";
import { percent, SOURCE_TEXT, STANCE_TEXT, VERDICT_TEXT } from "@/lib/labels";
import { Highlighted, VerdictMark } from "./ui";

const ORDER: Verdict[] = ["SUPPORTS", "REFUTES", "NOT_ENOUGH_INFO"];

function Exhibit({ item, letter }: { item: Evidence; letter: string }) {
  return (
    <li className="exhibit">
      <div className="exhibit-tab">
        <span className="letter">{letter}</span>
        <span className={`stance tone-${item.stance}`}>
          <VerdictMark verdict={item.stance} size={14} />
          {STANCE_TEXT[item.stance]}
        </span>
        <span className="strength" title="Relevance of the passage times the model's probability for this stance">
          strength {item.strength.toFixed(2)}
        </span>
      </div>
      <blockquote cite={item.url}>
        <Highlighted text={item.passage} quote={item.quote} />
      </blockquote>
      <p className="cite">
        <a href={item.quote_url} target="_blank" rel="noreferrer">
          {item.title}, {item.section}
        </a>
        <span>
          {SOURCE_TEXT[item.source] ?? item.source} · {item.version} · {item.license}
        </span>
      </p>
    </li>
  );
}

/** Below this, supporting and contradicting evidence are close to a tie, so the conflict is the headline. */
const CLOSE_CALL = 0.6;

export function Finding({ result }: { result: Verification }) {
  const close = result.conflicting_evidence && result.confidence < CLOSE_CALL;
  const tone = close ? "NOT_ENOUGH_INFO" : result.verdict;
  return (
    <article className={`finding tone-${tone}`} aria-label={`Verdict on: ${result.claim}`}>
      <p className="claim">{result.claim}</p>
      <div className="ruling">
        {!close && <VerdictMark verdict={result.verdict} size={34} />}
        <h2>{close ? "The sources conflict" : VERDICT_TEXT[result.verdict]}</h2>
        <p className="confidence">
          {close ? `leans “${VERDICT_TEXT[result.verdict].toLowerCase()}”, ` : ""}
          <strong>{result.confidence > 0.99 ? "over 99%" : percent(result.confidence)}</strong>{close ? "" : " confidence"}
        </p>
      </div>
      <dl className="odds">
        {ORDER.map((label) => (
          <div key={label}>
            <dt>{VERDICT_TEXT[label]}</dt>
            <dd>
              <span className="track" aria-hidden="true">
                <span className={`fill fill-${label}`} style={{ width: percent(result.probabilities[label], 1) }} />
              </span>
              {percent(result.probabilities[label])}
            </dd>
          </div>
        ))}
      </dl>
      <p className="explanation">{result.explanation}</p>
      {result.conflicting_evidence && !close && (
        <p className="conflict">The evidence conflicts: some passages support the claim and others contradict it.</p>
      )}
      <h3>Evidence read for this verdict</h3>
      <ol className="exhibits">
        {result.evidence.map((item, index) => (
          <Exhibit key={item.passage_id} item={item} letter={String.fromCharCode(65 + index)} />
        ))}
      </ol>
      <p className="timing">
        Checked in {(result.timing_ms.total / 1000).toFixed(1)} s: {result.timing_ms.retrieval} ms finding passages,{" "}
        {result.timing_ms.reading} ms reading them.
      </p>
    </article>
  );
}
