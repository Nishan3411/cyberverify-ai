"use client";

import { type FormEvent, type ReactNode, useEffect, useState } from "react";
import { api, messageOf } from "@/lib/api";
import { Loading, Notice } from "./ui";

/** Shows its children only to a signed-in owner. The server checks every request again. */
export function OwnerGate({ purpose, children }: { purpose: string; children: ReactNode }) {
  const [owner, setOwner] = useState<boolean | null>(null);
  const [token, setToken] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ owner: boolean }>("/session").then((s) => setOwner(s.owner), (problem) => { setOwner(false); setError(messageOf(problem)); });
  }, []);

  async function signIn(event: FormEvent) {
    event.preventDefault();
    setError("");
    try {
      await api("/session", { body: { token } });
      setToken("");
      setOwner(true);
    } catch (problem) {
      setError(messageOf(problem));
    }
  }

  if (owner === null) return <Loading label="Checking your session" />;
  if (!owner) {
    return (
      <form className="gate" onSubmit={signIn}>
        <h2>Owner sign-in</h2>
        <p>{purpose} The token was printed in the terminal when the server first started. To get a new one, run <code>python -m cyberverify owner-token</code>.</p>
        <label htmlFor="token">Owner token</label>
        <input id="token" type="password" autoComplete="current-password" value={token} required onChange={(e) => setToken(e.target.value)} />
        {error && <Notice tone="error"><p>{error}</p></Notice>}
        <button className="primary" type="submit">Sign in</button>
      </form>
    );
  }
  return (
    <>
      {children}
      <p className="signout"><button type="button" onClick={() => void api("/session", { method: "DELETE" }).then(() => setOwner(false))}>Sign out</button></p>
    </>
  );
}
