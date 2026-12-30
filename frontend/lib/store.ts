"use client";

import { useCallback, useSyncExternalStore } from "react";
import type { Verification } from "./api";

/** What a person collects stays in this browser. The server has no accounts and keeps no claims. */
export type Prefs = { theme: "system" | "light" | "dark"; size: "normal" | "large"; contents: boolean; details: boolean; split: number; keep: boolean };
export type Past = { id: string; at: string; result: Verification };
export type Clip = { passage_id: string; title: string; section: string; text: string; url: string; source: string };
export type Project = { id: string; name: string; notes: string; at: string; claims: Past[]; clips: Clip[] };
const START: { prefs: Prefs; history: Past[]; projects: Project[]; draft: string } = {
  prefs: { theme: "system", size: "normal", contents: true, details: false, split: 44, keep: true }, history: [], projects: [], draft: "",
};
type Key = keyof typeof START;

const memory = new Map<Key, unknown>(), ears = new Set<() => void>();
function read<K extends Key>(key: K): (typeof START)[K] {
  if (!memory.has(key)) {
    let value: unknown = START[key];
    try { const raw = localStorage.getItem(`cv-${key}`); if (raw) { const parsed = JSON.parse(raw) as unknown; value = key === "prefs" ? { ...START.prefs, ...(parsed as object) } : parsed; } } catch { /* unreadable: start fresh */ }
    memory.set(key, value);
  }
  return memory.get(key) as (typeof START)[K];
}
export let full = false;
export function write<K extends Key>(key: K, value: (typeof START)[K]): void {
  memory.set(key, value);
  try { localStorage.setItem(`cv-${key}`, JSON.stringify(value)); full = false; } catch { full = true; /* private mode or no space: it lasts until the page closes */ }
  ears.forEach((f) => f());
}
const listen = (f: () => void) => {
  const other = (e: StorageEvent) => { if (e.key?.startsWith("cv-")) { memory.delete(e.key.slice(3) as Key); f(); } };
  ears.add(f); addEventListener("storage", other);
  return () => { ears.delete(f); removeEventListener("storage", other); };
};
export function useStored<K extends Key>(key: K): [(typeof START)[K], (next: (typeof START)[K]) => void] {
  const value = useSyncExternalStore(listen, () => read(key), () => START[key]);
  return [value, useCallback((next) => write(key, next), [key])];
}
export const peek = read;

const LIMIT = 200, id = () => Math.random().toString(36).slice(2, 10);
export function remember(result: Verification): Past {
  const past = { id: id(), at: new Date().toISOString(), result };
  if (read("prefs").keep) write("history", [past, ...read("history").filter((p) => p.result.claim !== result.claim)].slice(0, LIMIT));
  return past;
}
export function newProject(name: string): Project {
  const project = { id: id(), name, notes: "", at: new Date().toISOString(), claims: [], clips: [] };
  write("projects", [project, ...read("projects")]);
  return project;
}
export const change = (pid: string, how: (p: Project) => Project): void => write("projects", read("projects").map((p) => (p.id === pid ? how(p) : p)));
export const addClaim = (pid: string, past: Past): void => change(pid, (p) => ({ ...p, claims: [past, ...p.claims.filter((c) => c.result.claim !== past.result.claim)] }));
export const addClip = (pid: string, clip: Clip): void => change(pid, (p) => ({ ...p, clips: [clip, ...p.clips.filter((c) => c.passage_id !== clip.passage_id)] }));

export function save(name: string, text: string, type = "text/plain"): void {
  const a = document.createElement("a"); a.href = URL.createObjectURL(new Blob([text], { type: `${type};charset=utf-8` })); a.download = name; a.click(); setTimeout(() => URL.revokeObjectURL(a.href), 1000);
}
export const when = (iso: string): string => new Date(iso).toLocaleString("en-GB", { day: "numeric", month: "short", year: "numeric", hour: "2-digit", minute: "2-digit" });
