"use client";

import Link from "next/link";
import { usePathname } from "next/navigation";
import type { ReactNode } from "react";

const PAGES = [
  ["/", "Verify"],
  ["/search/", "Knowledge base"],
  ["/evaluation/", "Evaluation"],
  ["/review/", "Label review"],
  ["/developers/", "Developers"],
] as const;

export function Shell({ children }: { children: ReactNode }) {
  const path = usePathname();
  return (
    <>
      <a className="skip" href="#main">Skip to content</a>
      <header className="masthead">
        <Link className="brand" href="/">
          <span>Cyber<mark>Verify</mark></span>
        </Link>
        <nav aria-label="Main">
          {PAGES.map(([href, label]) => (
            <Link key={href} href={href} aria-current={path === href || path + "/" === href ? "page" : undefined}>
              {label}
            </Link>
          ))}
        </nav>
      </header>
      <main id="main" tabIndex={-1}>{children}</main>
      <footer>
        <p>
          Verdicts describe what the indexed documents say. They are preliminary research output, not security advice.
          Source text belongs to its publishers; licences are listed under <Link href="/search/">Knowledge base</Link>.
        </p>
      </footer>
    </>
  );
}
