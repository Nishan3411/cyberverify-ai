"use client";

import { createContext, type KeyboardEvent, type ReactNode, useContext, useEffect, useRef, useState } from "react";
import type { Stance } from "@/lib/api";
import type { Clip, Past } from "@/lib/store";

export interface Desk {
  read(passage: string, quote?: string, stance?: Stance): void;
  say(text: string, action?: { name: string; run: () => void }): void;
  keep(what: { claim: Past } | { clip: Clip }): void;
}
export const DeskContext = createContext<Desk>({ read() {}, say() {}, keep() {} });
export const useDesk = () => useContext(DeskContext);

export const Head = ({ title, children, actions }: { title: string; children?: ReactNode; actions?: ReactNode }) => <header className="page-head"><div><h1>{title}</h1>{children && <p>{children}</p>}</div>{actions && <div className="actions">{actions}</div>}</header>;
export const Notice = ({ tone = "info", title, children }: { tone?: "info" | "error"; title?: string; children: ReactNode }) => <div className={`notice ${tone}`} role={tone === "error" ? "alert" : undefined}>{title && <strong>{title}</strong>}<div>{children}</div></div>;
export const Loading = ({ label }: { label: string }) => <div className="loading" role="status"><i aria-hidden="true" /><p>{label}</p></div>;
export const Empty = ({ title, children }: { title: string; children?: ReactNode }) => <div className="empty"><h2>{title}</h2>{children}</div>;
export const Pick = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) => <label className="field">{label}<select value={value} onChange={(e) => onChange(e.target.value as T)}>{options.map(([v, n]) => <option key={v} value={v}>{n}</option>)}</select></label>;
export const Switch = <T extends string>({ label, value, options, onChange }: { label: string; value: T; options: [T, string][]; onChange: (v: T) => void }) => <div className="switch" role="group" aria-label={label}>{options.map(([v, n]) => <button type="button" key={v} aria-pressed={v === value} onClick={() => onChange(v)}>{n}</button>)}</div>;

export function Tabs<T extends string>({ label, value, tabs, onChange, children }: { label: string; value: T; tabs: [T, string][]; onChange: (v: T) => void; children: ReactNode }) {
  const key = (e: KeyboardEvent) => {
    const step = { ArrowRight: 1, ArrowLeft: -1 }[e.key]; if (!step) return;
    e.preventDefault(); const next = (tabs.findIndex(([v]) => v === value) + step + tabs.length) % tabs.length;
    onChange(tabs[next]![0]); (e.currentTarget.children[next] as HTMLElement).focus();
  };
  return <><div className="tabs" role="tablist" aria-label={label} onKeyDown={key}>{tabs.map(([v, n]) => <button type="button" role="tab" key={v} id={`tab-${v}`} aria-controls={`panel-${label.replaceAll(" ", "-")}`} aria-selected={v === value} tabIndex={v === value ? 0 : -1} onClick={() => onChange(v)}>{n}</button>)}</div><div role="tabpanel" id={`panel-${label.replaceAll(" ", "-")}`} aria-labelledby={`tab-${value}`} className="panel" tabIndex={0}>{children}</div></>;
}

export function Dialog({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const box = useRef<HTMLDialogElement>(null);
  useEffect(() => { const d = box.current!, from = document.activeElement as HTMLElement | null; d.showModal(); return () => { d.close(); from?.focus?.(); }; }, []);
  return <dialog ref={box} aria-label={title} onCancel={(e) => { e.preventDefault(); onClose(); }} onClick={(e) => { if (e.target === box.current) onClose(); }}><div><header><h2>{title}</h2><button type="button" className="close" aria-label="Close" onClick={onClose}>×</button></header>{children}</div></dialog>;
}
export const Confirm = ({ title, yes, onYes, onClose, children }: { title: string; yes: string; onYes: () => void; onClose: () => void; children: ReactNode }) => <Dialog title={title} onClose={onClose}><p>{children}</p><div className="actions"><button type="button" className="danger" onClick={() => { onYes(); onClose(); }}>{yes}</button><button type="button" onClick={onClose}>Cancel</button></div></Dialog>;

/** Actions of one row. Opens at the button and works with the arrow keys. */
export function Menu({ label, items }: { label: string; items: ([string, () => void] | null)[] }) {
  const [at, setAt] = useState<{ x: number; y: number } | null>(null), button = useRef<HTMLButtonElement>(null), list = useRef<HTMLDivElement>(null);
  useEffect(() => {
    if (!at) return;
    (list.current?.firstElementChild as HTMLElement)?.focus();
    const away = (e: Event) => { if (!list.current?.contains(e.target as Node)) setAt(null); };
    addEventListener("pointerdown", away); addEventListener("scroll", away, true); addEventListener("resize", away);
    return () => { removeEventListener("pointerdown", away); removeEventListener("scroll", away, true); removeEventListener("resize", away); };
  }, [at]);
  const key = (e: KeyboardEvent) => {
    const all = [...(list.current?.children ?? [])] as HTMLElement[], i = all.indexOf(document.activeElement as HTMLElement);
    if (e.key === "ArrowDown") all[(i + 1) % all.length]?.focus(); else if (e.key === "ArrowUp") all[(i - 1 + all.length) % all.length]?.focus(); else if (e.key === "Escape" || e.key === "Tab") { setAt(null); button.current?.focus(); } else return;
    e.preventDefault(); e.stopPropagation();
  };
  return <span className="menu"><button type="button" ref={button} className="dots" aria-label={label} aria-haspopup="menu" aria-expanded={!!at} onClick={() => { const r = button.current!.getBoundingClientRect(); setAt(at ? null : { x: Math.max(8, r.right - 220), y: Math.min(r.bottom + 4, innerHeight - 44 * items.length - 12) }); }}><svg viewBox="0 0 20 20" width="18" height="18" aria-hidden="true"><circle cx="4" cy="10" r="1.700" /><circle cx="10" cy="10" r="1.700" /><circle cx="16" cy="10" r="1.700" /></svg></button>
    {at && <div role="menu" ref={list} style={{ left: at.x, top: at.y }} onKeyDown={key}>{items.filter((x) => x !== null).map(([name, run]) => <button type="button" role="menuitem" key={name} onClick={() => { setAt(null); button.current?.focus(); run(); }}>{name}</button>)}</div>}</span>;
}

export const SortHead = <K extends string>({ k, name, sort, onSort, className }: { k: K; name: string; className?: string; sort: { k: K; up: boolean }; onSort: (s: { k: K; up: boolean }) => void }) => <th scope="col" className={className} aria-sort={sort.k === k ? (sort.up ? "ascending" : "descending") : undefined}><button type="button" onClick={() => onSort({ k, up: sort.k === k ? !sort.up : true })}>{name}<i aria-hidden="true">{sort.k === k ? (sort.up ? "↑" : "↓") : ""}</i></button></th>;
export const Pages = ({ page, pages, onPage }: { page: number; pages: number; onPage: (n: number) => void }) => pages < 2 ? null : <nav className="pages" aria-label="Pages"><button type="button" disabled={page === 0} onClick={() => onPage(page - 1)}>Previous</button><span>Page {page + 1} of {pages}</span><button type="button" disabled={page >= pages - 1} onClick={() => onPage(page + 1)}>Next</button></nav>;

/** State that also lives in the address, so a view can be shared and the back button works. */
export function useQuery(key: string, initial = ""): [string, (v: string) => void] {
  const [value, setValue] = useState(initial);
  useEffect(() => { const load = () => setValue(new URLSearchParams(location.search).get(key) ?? initial); load(); addEventListener("popstate", load); return () => removeEventListener("popstate", load); }, [key, initial]);
  return [value, (v) => { const q = new URLSearchParams(location.search); if (v && v !== initial) q.set(key, v); else q.delete(key); const s = q.toString(); history.replaceState(history.state, "", `${location.pathname}${s ? `?${s}` : ""}`); setValue(v); }];
}
