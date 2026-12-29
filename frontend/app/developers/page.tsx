"use client";

import { type FormEvent, useCallback, useEffect, useState } from "react";
import { OwnerGate } from "@/components/OwnerGate";
import { DataTable } from "@/components/charts";
import { Loading, Notice } from "@/components/ui";
import { api, type ApiKey, messageOf } from "@/lib/api";

function Keys() {
  const [keys, setKeys] = useState<ApiKey[] | null>(null);
  const [rate, setRate] = useState(30);
  const [name, setName] = useState("");
  const [fresh, setFresh] = useState<{ name: string; key: string } | null>(null);
  const [copied, setCopied] = useState(false);
  const [confirming, setConfirming] = useState<number | null>(null);
  const [error, setError] = useState("");

  const refresh = useCallback(async () => {
    try {
      const data = await api<{ keys: ApiKey[]; default_rate: number }>("/keys");
      setKeys(data.keys);
      return data.default_rate;
    } catch (problem) {
      setError(messageOf(problem));
    }
  }, []);
  useEffect(() => void refresh().then((value) => value && setRate(value)), [refresh]);

  async function create(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      setFresh(await api<{ name: string; key: string }>("/keys", { body: { name, rate_per_minute: rate } }));
      setCopied(false);
      setName("");
      await refresh();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  async function revoke(id: number) {
    setConfirming(null);
    try {
      await api(`/keys/${id}`, { method: "DELETE" });
      await refresh();
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  return (
    <section className="block">
      <h2>API keys</h2>
      <form className="searchbar" onSubmit={create}>
        <div><label htmlFor="key-name">Name of the new key</label><input id="key-name" value={name} maxLength={60} required onChange={(e) => setName(e.target.value)} /></div>
        <div><label htmlFor="key-rate">Requests per minute</label><input id="key-rate" type="number" min={1} max={10000} value={rate} required onChange={(e) => setRate(e.target.valueAsNumber || 1)} /></div>
        <button className="primary" type="submit">Create key</button>
      </form>
      {error && <Notice tone="error"><p>{error}</p></Notice>}
      <div aria-live="polite">
        {fresh && (
          <Notice title={`Key for ${fresh.name}`}>
            <p>Copy it now. Only a fingerprint is stored, so it cannot be shown again.</p>
            <p className="secret"><code>{fresh.key}</code>
              <button type="button" onClick={() => void navigator.clipboard.writeText(fresh.key).then(() => setCopied(true), () => setError("The browser blocked copying. Select the key and copy it by hand."))}>{copied ? "Copied" : "Copy key"}</button>
            </p>
          </Notice>
        )}
      </div>
      {keys === null ? <Loading label="Loading keys" /> : keys.length === 0 ? <p>No keys yet. Create one to use the API or the browser extension.</p> : (
        <DataTable
          head={["Name", "Starts with", "Limit", "Requests", "Created", "Status"]}
          rows={keys.map((k) => [
            k.name, <code key="p">{k.prefix}</code>, `${k.rate_per_minute} a minute`, k.requests, k.created_at.slice(0, 10),
            k.revoked_at ? `Revoked ${k.revoked_at.slice(0, 10)}` : confirming === k.id
              ? <span key="r" className="confirm"><button type="button" onClick={() => void revoke(k.id)}>Revoke for good</button><button type="button" onClick={() => setConfirming(null)}>Keep</button></span>
              : <button key="r" type="button" onClick={() => setConfirming(k.id)}>Revoke</button>,
          ])}
        />
      )}
    </section>
  );
}

export default function DevelopersPage() {
  const [origin, setOrigin] = useState("http://127.0.0.1:7250");
  useEffect(() => setOrigin(window.location.origin), []);
  return (
    <>
      <div className="page-head">
        <h1>Use it from your own tools</h1>
        <p>A small JSON API returns the same verdicts, quotes and links as this site. The <a href="/docs">API reference</a> documents every field.</p>
      </div>
      <section className="block">
        <h2>Check a claim</h2>
        <pre tabIndex={0}><code>{`curl ${origin}/v1/verify \\
  -H "Authorization: Bearer $CYBERVERIFY_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"claim": "MD5 is a safe way to store passwords."}'`}</code></pre>
        <DataTable
          head={["Endpoint", "What it does"]}
          rows={[
            [<code key="1">POST /v1/verify</code>, "Checks one claim and returns the verdict, probabilities, quotes and links."],
            [<code key="2">POST /v1/verify-text</code>, "Splits a text into statements and checks up to 8. Costs one request per statement."],
            [<code key="3">POST /v1/search</code>, "Returns the passages that match a query."],
          ]}
        />
        <p className="fine">Every answer has <code>X-RateLimit-Remaining</code>. After the limit you get status 429 with <code>Retry-After</code> in seconds.</p>
      </section>
      <section className="block">
        <h2>Browser extension</h2>
        <p>Select a sentence on any page and check it from the context menu. In Chrome, open <code>chrome://extensions</code>, turn on developer mode, choose “Load unpacked” and pick the <code>extension</code> folder of this project. Then add this server’s address and an API key on its options page.</p>
      </section>
      <OwnerGate purpose="Only the owner can create and revoke API keys."><Keys /></OwnerGate>
    </>
  );
}
