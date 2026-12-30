import Link from "next/link";
import { VerdictLabel } from "@/components/marks";
import type { Verdict } from "@/lib/api";
import { sure } from "@/lib/labels";
import { Caution } from "~/components/caution";
import { Check } from "~/components/check";
import { Choose } from "~/components/choose";
import { REPO } from "~/components/repo";
import { Story } from "~/components/story";
import known from "~/data/claims.json";

const wrong = known.filter((k) => k.label && k.label !== k.r.verdict).sort((a, b) => b.r.confidence - a.r.confidence), said = known.filter((k) => k.label).length;
const sources: [string, string, string, string, string][] = [
  ["OWASP Cheat Sheet Series", "142 sheets", "OWASP Foundation", "CC BY-SA 4.0", "https://cheatsheetseries.owasp.org/"],
  ["Common Weakness Enumeration", "956 entries", "The MITRE Corporation, version 5.0", "MITRE CWE terms of use", "https://cwe.mitre.org/"],
  ["SP 800-53 Rev. 5", "300 controls", "NIST", "US public domain", "https://csrc.nist.gov/pubs/sp/800/53/r5/upd1/final"],
  ["SP 800-218, SSDF", "19 practices", "NIST", "US public domain", "https://csrc.nist.gov/pubs/sp/800/218/final"],
  ["SP 800-63B-4", "10 chapters", "NIST", "US public domain", "https://pages.nist.gov/800-63-4/sp800-63b.html"],
  ["The HTTPS-Only Standard", "10 pages", "US CIO Council, GSA", "CC0 1.0, US public domain", "https://https.cio.gov/"],
];

export default function Home() {
  return (
    <>
      <Story />
      <Check titles={known.map((k) => k.r.claim)} count={known.length} />
      <Caution />
      <section className="errata" id="errata" aria-labelledby="errata-title">
        <header><h2 id="errata-title">Errata</h2><p className="lede">Of {said} claims in everyday words, {wrong.length} came out differently from their label. Here is every one, the most confident first. A high confidence did not prevent it.</p></header>
        <ol>{wrong.map((k) => <li key={k.r.claim}><p className="claim"><Choose claim={k.r.claim} /></p><dl><div><dt>It said</dt><dd><VerdictLabel verdict={k.r.verdict as Verdict} /> {sure(k.r.confidence)}</dd></div><div><dt>The label says</dt><dd><VerdictLabel verdict={k.label as Verdict} /></dd></div></dl><p className="why">Reason for the label: {k.why}</p></li>)}</ol>
        <p className="note">The labels are the work of an AI model as well, and nobody has verified them yet. So some of these may be mistakes in the label. The app has a page where you can judge them yourself, without seeing the label first. <Link href="/evaluation/">All results and charts</Link></p>
      </section>
      <section className="imprint" aria-labelledby="imprint-title">
        <header><h2 id="imprint-title">What it has read, and nothing else.</h2></header>
        <ul>{sources.map(([name, n, by, licence, url]) => <li key={name}><h3><a href={url}>{name}</a></h3><p>{n}<br />{by}<br />{licence}</p></li>)}</ul>
        <p className="note">Each source is pinned to one version and checked by its SHA-256. News, vendor blogs and this year’s attacks are not in it. A claim about them ends with “not enough evidence”.</p>
      </section>
      <section className="own" aria-labelledby="own-title">
        <h2 id="own-title">It runs on your computer.</h2>
        <div><p className="lede">Three small models and the documents fit on a laptop with 16 GB of memory. No claim leaves it. The app also checks whole texts, compares documents, maps how they relate, keeps projects, and has a JSON API and a browser extension.</p>
          <p className="after"><Link className="button primary" href="/docs/">Run it yourself</Link><a href={`${REPO}/blob/main/README.md#limitations`}>All known limits</a></p></div>
      </section>
    </>
  );
}
