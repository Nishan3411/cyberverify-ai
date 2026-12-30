import "@fontsource-variable/literata/standard.css";
import "@fontsource-variable/geist/wght.css";
import "@fontsource/ibm-plex-mono/latin-400.css";
import "../../frontend/styles/tokens.css";
import "../../frontend/styles/parts.css";
import "../../frontend/styles/pages.css";
import "./globals.css";
import type { Metadata, Viewport } from "next";
import type { ReactNode } from "react";
import { Footer, Header } from "~/components/frame";

export const metadata: Metadata = {
  title: { default: "CyberVerify AI: security claims deserve evidence", template: "%s | CyberVerify AI" },
  description: "Check a sentence about security against 1,437 documents from OWASP, MITRE, NIST and the GSA. Every verdict comes with the exact passage behind it.",
};
export const viewport: Viewport = { width: "device-width", initialScale: 1, themeColor: "#F8F8F4", colorScheme: "light" };

export default function Layout({ children }: { children: ReactNode }) {
  return <html lang="en"><body><Header /><main id="main">{children}</main><Footer /></body></html>;
}
