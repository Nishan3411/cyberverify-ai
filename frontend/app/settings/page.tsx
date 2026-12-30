"use client";

import { useEffect, useState } from "react";
import { Confirm, Head, Switch, useDesk } from "@/components/ui";
import { type About, api } from "@/lib/api";
import { plural } from "@/lib/labels";
import { save, useStored } from "@/lib/store";

export default function SettingsPage() {
  const desk = useDesk(), [prefs, setPrefs] = useStored("prefs"), [past, setPast] = useStored("history"), [projects, setProjects] = useStored("projects"), [about, setAbout] = useState<About | null>(null), [asking, setAsking] = useState(false);
  useEffect(() => { api<About>("/about").then(setAbout, () => {}); }, []);
  return (
    <>
      <Head title="Settings">These choices belong to this browser.</Head>
      <section className="setting"><h2>Appearance</h2><div>
        <p>Theme</p><Switch label="Theme" value={prefs.theme} options={[["system", "As the system"], ["light", "Light"], ["dark", "Dark"]]} onChange={(theme) => setPrefs({ ...prefs, theme })} />
        <p>Text size</p><Switch label="Text size" value={prefs.size} options={[["normal", "Normal"], ["large", "Large"]]} onChange={(size) => setPrefs({ ...prefs, size })} />
      </div></section>
      <section className="setting"><h2>Your data</h2><div>
        <label className="check"><input type="checkbox" checked={prefs.keep} onChange={(e) => setPrefs({ ...prefs, keep: e.target.checked })} />Keep a history of checked claims in this browser</label>
        <p className="note">{plural(past.length, "result")} in the history, {plural(projects.length, "project")}. None of it is stored on the server.</p>
        <div className="actions"><button type="button" onClick={() => save("cyberverify-data.json", JSON.stringify({ history: past, projects }, null, 2), "application/json")}>Download everything</button><button type="button" disabled={!past.length && !projects.length} onClick={() => setAsking(true)}>Delete everything</button></div>
      </div></section>
      <section className="setting"><h2>What produces a verdict</h2><div>{about?.models ? <dl className="facts"><div><dt>Search by meaning</dt><dd><code>{about.models.embedder}</code></dd></div><div><dt>Reranker</dt><dd><code>{about.models.reranker}</code></dd></div><div><dt>Reading</dt><dd><code>{about.models.nli}</code></dd></div><div><dt>Strength needed for a verdict</dt><dd>{about.models.abstain_threshold}</dd></div><div><dt>Temperature</dt><dd>{about.models.temperature}</dd></div><div><dt>Knowledge base</dt><dd>{about.models.passages.toLocaleString("en")} passages, <code>{about.models.corpus_sha256.slice(0, 16)}</code></dd></div><div><dt>Limit</dt><dd>{about.limits.web_rate} checks a minute from one address</dd></div><div><dt>Version</dt><dd>{about.version}</dd></div></dl> : <p className="note">The server has not answered yet.</p>}<p className="note">The two numbers were fitted on 85 development claims. They cannot be changed here, because a verdict would then no longer match the published evaluation.</p></div></section>
      <section className="setting"><h2>Keyboard</h2><div><dl className="facts"><div><dt><kbd>⌘</kbd> <kbd>K</kbd> or <kbd>Ctrl</kbd> <kbd>K</kbd></dt><dd>Search pages, documents and claims</dd></div><div><dt><kbd>Enter</kbd></dt><dd>Check the claim</dd></div><div><dt><kbd>Esc</kbd></dt><dd>Close the document or the dialog</dd></div><div><dt><kbd>←</kbd> <kbd>→</kbd> on the middle line</dt><dd>Change the width of the two columns</dd></div></dl></div></section>
      {asking && <Confirm title="Delete history and projects?" yes="Delete everything" onYes={() => { const a = past, b = projects; setPast([]); setProjects([]); desk.say("Deleted from this browser.", { name: "Undo", run: () => { setPast(a); setProjects(b); } }); }} onClose={() => setAsking(false)}>{plural(past.length, "result")} and {plural(projects.length, "project")} are removed from this browser.</Confirm>}
    </>
  );
}
