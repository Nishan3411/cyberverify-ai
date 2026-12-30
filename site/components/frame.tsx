"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import { useEffect, useState } from "react";
import { Logo } from "@/components/marks";
import { REPO } from "./repo";

const links: [string, string][] = [["/#check", "Check a claim"], ["/#errata", "Errata"], ["/evaluation/", "How often it is right"], ["/docs/", "Run it"]];

export function Header() {
  const path = usePathname(), [open, setOpen] = useState(false);
  useEffect(() => { setOpen(false); }, [path]);
  useEffect(() => {
    if (!open) return;
    const k = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(false); };
    addEventListener("keydown", k); return () => removeEventListener("keydown", k);
  }, [open]);
  return (
    <header className="head" data-open={open ? "" : undefined}>
      <a className="skip" href="#main">Skip to content</a>
      <Link href="/" className="brand" aria-label="CyberVerify, home"><Logo size={30} /><span>CyberVerify</span></Link>
      <button type="button" className="head-menu" aria-expanded={open} aria-controls="nav" onClick={() => setOpen(!open)}>{open ? "Close" : "Menu"}</button>
      <nav id="nav" aria-label="Main">{links.map(([href, name]) => <Link key={href} href={href} onClick={() => setOpen(false)} aria-current={path === href ? "page" : undefined}>{name}</Link>)}<a href={REPO}>Source</a></nav>
    </header>
  );
}

export function Footer() {
  return (
    <footer className="foot">
      <Logo size={56} />
      <p>CyberVerify is an open-source portfolio project by Nishant Panchal, built with AI assistance. A verdict says what the indexed documents say, as read by a model. It is not security advice. OWASP, MITRE, NIST and the GSA are not involved in this project and do not endorse it.</p>
      <ul><li><Link href="/docs/">Run it yourself</Link></li><li><Link href="/evaluation/">Evaluation</Link></li><li><a href={REPO}>Source code</a></li><li><a href={`${REPO}/blob/main/LICENSE`}>Licence</a></li></ul>
    </footer>
  );
}
