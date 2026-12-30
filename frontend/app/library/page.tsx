"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { useDocs } from "@/components/doc-pick";
import { DocText } from "@/components/reader";
import { Head, Loading, Notice, Pages, Pick, SortHead, useQuery } from "@/components/ui";
import { type Corpus, type Doc, type DocCard, messageOf, once } from "@/lib/api";
import { plural, short, SOURCE_TEXT } from "@/lib/labels";

const Cards = ({ title, items, onOpen, note }: { title: string; items: (DocCard & { score?: number })[]; onOpen: (id: string) => void; note?: string }) => items.length ? <section><h3>{title}</h3>{note && <p className="note">{note}</p>}<ul>{items.map((d) => <li key={d.id}><button type="button" className="row-link" onClick={() => onOpen(d.id)}>{short(d.title)}</button><small>{SOURCE_TEXT[d.source]}{d.score !== undefined && `, similarity ${d.score.toFixed(2)}`}</small></li>)}</ul></section> : null;

function One({ id, onOpen, onBack }: { id: string; onOpen: (id: string) => void; onBack: () => void }) {
  const [doc, setDoc] = useState<Doc | null>(null), [error, setError] = useState("");
  useEffect(() => { setDoc(null); setError(""); once<Doc>(`/documents/${encodeURIComponent(id)}`).then(setDoc, (e) => setError(messageOf(e))); scrollTo(0, 0); }, [id]);
  if (error) return <><Notice tone="error"><p>{error}</p></Notice><button type="button" onClick={onBack}>All documents</button></>;
  if (!doc) return <Loading label="Opening the document" />;
  const parts = [...new Set(doc.text.map((p) => p.section))];
  return (
    <>
      <p><button type="button" className="quiet back" onClick={onBack}>All documents</button></p>
      <Head title={short(doc.title)} actions={<><Link className="button" href={`/compare/?left=${encodeURIComponent(doc.id)}`}>Compare</Link><Link className="button" href={`/graph/?doc=${encodeURIComponent(doc.id)}`}>Show in the graph</Link><a className="button" href={doc.url} target="_blank" rel="noreferrer">Original</a></>}>{SOURCE_TEXT[doc.source]}, {doc.version}. {plural(doc.passages, "passage")}, {doc.topic}. Licence: {doc.license}. Select any sentence to check it.</Head>
      <div className="document"><DocText doc={doc} /><aside>
        {parts.length > 2 && <section><h3>In this document</h3><ul className="parts">{parts.map((p) => <li key={p}><button type="button" className="row-link" onClick={() => [...document.querySelectorAll(".doc-text h3")].find((h) => h.textContent === p)?.scrollIntoView({ block: "start" })}>{p.split(" > ").at(-1)}</button></li>)}</ul></section>}
        <Cards title="Similar documents" items={doc.similar} onOpen={onOpen} /><Cards title="Mentions" items={doc.mentions} onOpen={onOpen} /><Cards title="Mentioned by" items={doc.mentioned_by} onOpen={onOpen} />
      </aside></div>
    </>
  );
}

export default function LibraryPage() {
  const [docs, waiting] = useDocs(), [corpus, setCorpus] = useState<Corpus | null>(null), [open, setOpen] = useQuery("doc"), [find, setFind] = useQuery("find"), [source, setSource] = useQuery("source"), [topic, setTopic] = useQuery("topic"), [sort, setSort] = useState<{ k: "title" | "source" | "topic" | "passages"; up: boolean }>({ k: "title", up: true }), [page, setPage] = useState(0);
  useEffect(() => { once<Corpus>("/corpus").then(setCorpus, () => {}); }, []);
  const go = (id: string) => { history.pushState(null, "", id ? `/library/?doc=${encodeURIComponent(id)}` : "/library/"); dispatchEvent(new PopStateEvent("popstate")); };
  if (open) return <One id={open} onOpen={go} onBack={() => go("")} />;
  const words = find.toLowerCase().split(/\s+/).filter(Boolean), list = (docs ?? []).filter((d) => (!source || d.source === source) && (!topic || d.topic === topic) && words.every((w) => `${d.title} ${d.id}`.toLowerCase().includes(w))).sort((a, b) => (sort.k === "passages" ? a.passages - b.passages : short(a[sort.k]).localeCompare(short(b[sort.k]), "en", { numeric: true })) * (sort.up ? 1 : -1)), per = 40, topics = [...new Set((docs ?? []).map((d) => d.topic))].sort();
  const reset = (f: () => void) => { f(); setPage(0); };
  return (
    <>
      <Head title="Library">{corpus ? <>{corpus.documents.toLocaleString("en")} documents, split into {corpus.passages.toLocaleString("en")} passages. Every version is pinned and checked by its SHA-256.</> : "All documents that a claim is checked against."}</Head>
      {corpus && <dl className="sources">{corpus.sources.map((s) => <div key={s.key}><dt><button type="button" className="row-link" aria-pressed={source === s.key} onClick={() => reset(() => setSource(source === s.key ? "" : s.key))}>{s.name}</button></dt><dd>{plural(s.documents, "document")}<br /><small>{s.publisher}, {s.version}<br /><a href={s.license_url} target="_blank" rel="noreferrer">{s.license}</a></small></dd></div>)}</dl>}
      <div className="filters"><label className="field">Title or number<input type="search" value={find} placeholder="Password, CWE-79, AC-7" onChange={(e) => reset(() => setFind(e.target.value))} /></label><Pick label="Source" value={source} options={[["", "All sources"], ...Object.entries(SOURCE_TEXT)]} onChange={(v) => reset(() => setSource(v))} /><Pick label="Topic" value={topic} options={[["", "All topics"], ...topics.map((t) => [t, t] as [string, string])]} onChange={(v) => reset(() => setTopic(v))} /><p className="note" role="status">{docs ? plural(list.length, "document") : ""}</p></div>
      {!docs ? <Loading label={waiting || "Loading the catalogue"} /> : <><div className="table-scroll"><table className="wide"><thead><tr><SortHead k="title" name="Title" sort={sort} onSort={setSort} /><SortHead k="source" name="Source" sort={sort} onSort={setSort} /><SortHead className="x" k="topic" name="Topic" sort={sort} onSort={setSort} /><SortHead k="passages" name="Passages" sort={sort} onSort={setSort} /></tr></thead><tbody>{list.slice(page * per, (page + 1) * per).map((d) => <tr key={d.id}><th scope="row"><button type="button" className="row-link" onClick={() => go(d.id)}>{short(d.title)}</button></th><td>{SOURCE_TEXT[d.source]}</td><td className="x">{d.topic}</td><td className="n">{d.passages}</td></tr>)}</tbody></table></div>{!list.length && <p className="note">No document matches. <button type="button" className="row-link" onClick={() => reset(() => { setFind(""); setSource(""); setTopic(""); })}>Clear the filters</button></p>}<Pages page={page} pages={Math.ceil(list.length / per)} onPage={(n) => { setPage(n); document.querySelector(".filters")?.scrollIntoView(); }} /></>}
      {corpus && <section className="block"><h2>Credits</h2>{corpus.sources.map((s) => <p key={s.key} className="note">{s.attribution} <a href={s.homepage} target="_blank" rel="noreferrer">{s.homepage.replace(/^https:\/\/|\/$/g, "")}</a></p>)}<p className="note">Topics are assigned from titles by simple rules. They are used for filtering, never for a verdict.</p></section>}
    </>
  );
}
