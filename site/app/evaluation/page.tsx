import type { Metadata } from "next";
import { Dashboard } from "@/components/evaluation";
import type { Report } from "@/lib/api";
import report from "~/data/report.json";

export const metadata: Metadata = { title: "How often it is right", description: "Accuracy, calibration, every mistake and the limits of the benchmark behind CyberVerify AI." };

export default function Evaluation() {
  return (
    <article className="page wide-page">
      <header><h1>How often it is right</h1><p className="lede">188 claims that were not used for tuning, and what became of them.</p></header>
      <div className="notice"><strong>Read this first</strong><div><p>An AI model wrote the claims and their labels. No person has verified them. These numbers help to compare versions of the program. They do not prove that it is accurate on your claims.</p></div></div>
      <Dashboard report={report as unknown as Report} live={false} />
    </article>
  );
}
