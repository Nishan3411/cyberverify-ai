"use client";

import { useEffect, useState } from "react";
import { Dashboard } from "@/components/evaluation";
import { Head, Loading, Notice } from "@/components/ui";
import { api, messageOf, type Report } from "@/lib/api";

export default function EvaluationPage() {
  const [report, setReport] = useState<Report | null>(null);
  const [error, setError] = useState("");
  useEffect(() => {
    api<Report>("/evaluation").then(setReport, (problem) => setError(messageOf(problem)));
  }, []);
  return (
    <>
      <Head title="How often it is right">Results on the benchmark of cybersecurity claims. Each claim is tied to a passage, or marked as one that the documents do not settle.</Head>
      <Notice title="Preliminary results">
        <p>The claims and their labels were written by an AI model and have not been independently verified by people. Read these numbers as a guide for development, not as proof of accuracy.</p>
      </Notice>
      {error ? <Notice tone="error" title="No results to show"><p>{error}</p></Notice> : report ? <Dashboard report={report} /> : <Loading label="Loading results" />}
    </>
  );
}
