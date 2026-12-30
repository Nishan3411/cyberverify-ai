"use client";

import Link from "next/link";
import { useRef, useState } from "react";
import { VerdictLabel } from "@/components/marks";
import { Confirm, Empty, Head, Loading, Menu, Notice, useDesk, useQuery } from "@/components/ui";
import { api, messageOf, type Verification } from "@/lib/api";
import { bullets, cite, headline, isClose, plural, report, short, SOURCE_TEXT, sure } from "@/lib/labels";
import { addClaim, addClip, change, newProject, type Project, save, useStored, when } from "@/lib/store";

const SAMPLE = ["Passwords should be changed every 90 days even without a sign of compromise.", "Password rules must require a mix of character types.", "New passwords should be compared with a list of commonly used passwords.", "Fast hash functions are a good choice for storing passwords."];

function One({ p, onBack }: { p: Project; onBack: () => void }) {
  const desk = useDesk(), [asking, setAsking] = useState(false), [projects, setProjects] = useStored("projects"), count = (v: string) => p.claims.filter((c) => headline(c.result) === v).length;
  const text = () => `${report(p.claims.map((c) => c.result), p.name, p.notes)}${p.clips.length ? `\n## Saved passages\n\n${p.clips.map((c) => `> ${c.text.replaceAll("\n", "\n> ")}\n>\n> ${c.title}, ${c.section}. ${c.url}\n`).join("\n")}` : ""}`;
  return (
    <>
      <p><button type="button" className="quiet back" onClick={onBack}>All projects</button></p>
      <Head title={p.name} actions={<><button type="button" onClick={() => save(`${p.name.toLowerCase().replace(/[^a-z0-9]+/g, "-").slice(0, 40)}.md`, text(), "text/markdown")}>Download report</button><Menu label="More for this project" items={[["Rename", () => { const n = prompt("New name", p.name)?.trim(); if (n) change(p.id, (x) => ({ ...x, name: n.slice(0, 80) })); }], ["Copy source list", () => void navigator.clipboard.writeText([...new Set([...p.claims.flatMap((c) => c.result.evidence.filter((e) => e.stance !== "RELATED").map(cite)), ...p.clips.map((c) => `${c.title}, ${c.section}. ${c.url}`)])].join("\n")).then(() => desk.say("Source list copied."), () => desk.say("The browser blocked copying."))], ["Download as JSON", () => save("project.json", JSON.stringify(p, null, 2), "application/json")], ["Delete project", () => setAsking(true)]]} /></>}>{plural(p.claims.length, "claim")}: {count("Supported")} supported, {count("Refuted")} refuted, {count("The sources conflict")} in conflict, {count("Not enough evidence")} open. {plural(p.clips.length, "saved passage")}.</Head>
      <div className="project"><div>
        <label className="field">Notes<textarea rows={5} value={p.notes} onChange={(e) => change(p.id, (x) => ({ ...x, notes: e.target.value }))} placeholder="What is the question, and what have you learned?" /></label>
        <h2>Claims</h2>{p.claims.length ? <ol className="project-claims">{p.claims.map((c) => <li key={c.id}><Link className="row-link words" href={`/?past=${c.id}`}>{c.result.claim}</Link><p><VerdictLabel verdict={c.result.verdict} close={isClose(c.result)} />{!isClose(c.result) && ` ${sure(c.result.confidence)}`}</p><blockquote className="words">{c.result.evidence[0]?.quote}</blockquote><small>{c.result.evidence[0]?.title}</small><Menu label={`Actions for: ${c.result.claim}`} items={[["Remove from the project", () => { const old = projects; change(p.id, (x) => ({ ...x, claims: x.claims.filter((y) => y.id !== c.id) })); desk.say("Removed from the project.", { name: "Undo", run: () => setProjects(old) }); }]]} /></li>)}</ol> : <p className="note"><Link href="/">Check a claim</Link> and choose “Save to a project”.</p>}
      </div><div><h2>Passages</h2>{p.clips.length ? <ol className="clips">{p.clips.map((c) => <li key={c.passage_id}><p className="words">{bullets(c.text)}</p><button type="button" className="row-link" onClick={() => desk.read(c.passage_id)}>{short(c.title)}</button><small>{c.section}, {SOURCE_TEXT[c.source]}</small><button type="button" className="quiet" onClick={() => change(p.id, (x) => ({ ...x, clips: x.clips.filter((y) => y.passage_id !== c.passage_id) }))}>Remove</button></li>)}</ol> : <p className="note">Save passages from the <Link href="/search/">evidence search</Link> or from any document.</p>}</div></div>
      {asking && <Confirm title={`Delete “${p.name}”?`} yes="Delete" onYes={() => { const old = projects; setProjects(projects.filter((x) => x.id !== p.id)); onBack(); desk.say("Project deleted.", { name: "Undo", run: () => setProjects(old) }); }} onClose={() => setAsking(false)}>Its {plural(p.claims.length, "claim")}, passages and notes are removed from this browser.</Confirm>}
    </>
  );
}

export default function ProjectsPage() {
  const desk = useDesk(), [projects, setProjects] = useStored("projects"), [open, setOpen] = useQuery("id"), [name, setName] = useState(""), [busy, setBusy] = useState(false), [error, setError] = useState(""), file = useRef<HTMLInputElement>(null), p = projects.find((x) => x.id === open);
  const go = (id: string) => { history.pushState(null, "", id ? `/projects/?id=${id}` : "/projects/"); setOpen(id); };
  async function sample() {
    setBusy(true); setError("");
    try {
      const made = newProject("Sample: password rules"); change(made.id, (x) => ({ ...x, notes: "Our draft policy repeats some old advice. Which parts do current documents still support?" }));
      for (const claim of [...SAMPLE].reverse()) addClaim(made.id, { id: Math.random().toString(36).slice(2, 10), at: new Date().toISOString(), result: await api<Verification>("/verify", { body: { claim } }) });
      const { hits } = await api<{ hits: { passage_id: string; title: string; section: string; text: string; url: string; source: string }[] }>("/search", { body: { query: "verifiers shall not require passwords to be changed periodically", k: 1 } });
      if (hits[0]) { const { passage_id, title, section, text, url, source } = hits[0]; addClip(made.id, { passage_id, title, section, text, url, source }); }
      go(made.id);
    } catch (e) { setError(messageOf(e)); }
    setBusy(false);
  }
  async function load(f?: File) {
    if (!f) return; setError("");
    try { const d = JSON.parse(await f.text()) as Project; if (typeof d.name !== "string" || !Array.isArray(d.claims) || !Array.isArray(d.clips) || !d.claims.every((c) => typeof c?.result?.claim === "string" && Array.isArray(c.result.evidence))) throw new Error(); setProjects([{ id: Math.random().toString(36).slice(2, 10), name: d.name.slice(0, 80), notes: String(d.notes ?? ""), at: new Date().toISOString(), claims: d.claims, clips: d.clips }, ...projects]); desk.say("Project loaded."); } catch { setError("This file is not a project exported by CyberVerify."); }
  }
  if (p) return <One p={p} onBack={() => go("")} />;
  return (
    <>
      <Head title="Projects" actions={<><button type="button" onClick={() => file.current?.click()}>Load from a file</button><input ref={file} type="file" accept="application/json" hidden onChange={(e) => { void load(e.target.files?.[0]); e.target.value = ""; }} /></>}>Claims, passages and notes that belong together. Stored in this browser, exported when you want.</Head>
      <form className="inline" onSubmit={(e) => { e.preventDefault(); if (name.trim()) { const n = newProject(name.trim()); setName(""); go(n.id); } }}><label className="field">New project<input value={name} maxLength={80} required placeholder="Password policy" onChange={(e) => setName(e.target.value)} /></label><button type="submit" className="primary">Create</button></form>
      {error && <Notice tone="error"><p>{error}</p></Notice>}
      {busy ? <Loading label="Checking four claims for the sample project" /> : projects.length ? <ul className="project-list">{projects.map((x) => <li key={x.id}><button type="button" className="row-link" onClick={() => go(x.id)}>{x.name}</button><span>{plural(x.claims.length, "claim")}, {plural(x.clips.length, "passage")}</span><small>{when(x.at)}</small></li>)}</ul> : <Empty title="No projects yet"><p>Create one, or let CyberVerify fill a sample with four claims about password rules. They are checked now, not faked.</p><button type="button" onClick={() => void sample()}>Make the sample project</button></Empty>}
    </>
  );
}
