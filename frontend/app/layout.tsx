import "@fontsource-variable/literata/standard.css";
import "@fontsource-variable/geist/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "../styles/tokens.css";
import "../styles/shell.css";
import "../styles/parts.css";
import "../styles/pages.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Shell } from "@/components/shell";

export const metadata: Metadata = {
  title: { default: "Check a claim | CyberVerify AI", template: "%s | CyberVerify AI" },
  description: "Check cybersecurity claims against OWASP, MITRE and NIST documents, with the exact passage behind every verdict.",
  icons: { icon: "/icon.svg" },
};
export const viewport: Viewport = { themeColor: [{ media: "(prefers-color-scheme: light)", color: "#F8F8F4" }, { media: "(prefers-color-scheme: dark)", color: "#121614" }] };

export default function Layout({ children }: { children: ReactNode }) {
  // The script sets the theme before the first paint. It has to stand before everything else.
  return <html lang="en" suppressHydrationWarning><head><script src="/theme.js" /></head><body><Shell>{children}</Shell></body></html>;
}
