"use client";

import { type FormEvent, useEffect, useState } from "react";
import { DataTable } from "@/components/charts";
import { Loading, Notice } from "@/components/ui";
import { api, type Corpus, messageOf, type SearchHit } from "@/lib/api";
import { MODE_TEXT, SOURCE_TEXT } from "@/lib/labels";

const MODES = ["hybrid+rerank", "hybrid", "dense", "bm25"];

export default function SearchPage() {
  const [corpus, setCorpus] = useState<Corpus | null>(null);
  const [query, setQuery] = useState("");
  const [mode, setMode] = useState(MODES[0] as string);
  const [hits, setHits] = useState<SearchHit[] | null>(null);
  const [error, setError] = useState("");
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    api<Corpus>("/corpus").then(setCorpus, (problem) => setError(messageOf(problem)));
  }, []);

  async function search(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError("");
    try {
      setHits((await api<{ hits: SearchHit[] }>("/search", { body: { query, k: 10, mode } })).hits);
    } catch (problem) {
      setHits(null);
      setError(messageOf(problem));
    }
    setBusy(false);
  }

  return (
    <>
      <div className="page-head">
        <h1>Search the knowledge base</h1>
        <p>
          {corpus
            ? `${corpus.passages.toLocaleString("en")} passages from ${corpus.documents.toLocaleString("en")} documents. Every verdict is drawn from this text and nothing else.`
            : "Every verdict is drawn from these passages and nothing else."}
        </p>
      </div>
      <form className="searchbar" onSubmit={search} role="search">
        <div>
          <label htmlFor="query">Search for</label>
          <input id="query" type="search" value={query} minLength={2} maxLength={400} required onChange={(e) => setQuery(e.target.value)} />
        </div>
        <div>
          <label htmlFor="mode">Method</label>
          <select id="mode" value={mode} onChange={(e) => setMode(e.target.value)}>
            {MODES.map((m) => <option key={m} value={m}>{MODE_TEXT[m]}</option>)}
          </select>
        </div>
        <button className="primary" type="submit" disabled={busy}>{busy ? "Searching" : "Search"}</button>
      </form>
      <section aria-live="polite" aria-busy={busy}>
        {error && <Notice tone="error" title="Search did not work"><p>{error}</p></Notice>}
        {busy && <Loading label="Searching" />}
        {!busy && hits?.length === 0 && <Notice title="Nothing found"><p>No passage shares a word with this search. Try the dense or hybrid method.</p></Notice>}
        {!busy && hits && hits.length > 0 && (
          <ol className="hits">
            {hits.map((hit) => (
              <li key={hit.passage_id}>
                <p className="hit-title"><a href={hit.url} target="_blank" rel="noreferrer">{hit.title}, {hit.section}</a></p>
                <p className="hit-text">{hit.text}</p>
                <p className="fine">
                  {SOURCE_TEXT[hit.source] ?? hit.source} · {hit.passage_id} · keyword rank {hit.bm25_rank ?? "over 50"} · semantic rank {hit.dense_rank ?? "over 50"}
                </p>
              </li>
            ))}
          </ol>
        )}
      </section>
      {corpus && (
        <section className="block">
          <h2>Sources and licences</h2>
          <DataTable
            head={["Source", "Version", "Documents", "Passages", "Licence"]}
            rows={corpus.sources.map((s) => [
              <a key="s" href={s.homepage} target="_blank" rel="noreferrer">{s.name}</a>, s.version, s.documents.toLocaleString("en"), s.passages.toLocaleString("en"),
              <a key="l" href={s.license_url} target="_blank" rel="noreferrer">{s.license}</a>,
            ])}
          />
          <ul className="plain-list fine">{corpus.sources.map((s) => <li key={s.key}>{s.attribution}</li>)}</ul>
        </section>
      )}
    </>
  );
}
