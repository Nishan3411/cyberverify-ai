export const CONTENTS: { part: string; pages: { href: string; name: string; about: string }[] }[] = [
  { part: "Check", pages: [
    { href: "/", name: "A claim", about: "One statement, its verdict and the evidence" },
    { href: "/research/", name: "A whole text", about: "Every statement in a text, marked where it stands" },
  ] },
  { part: "Read", pages: [
    { href: "/search/", name: "Evidence", about: "Search all passages, and see what each method finds" },
    { href: "/library/", name: "Library", about: "All documents, their versions and licences" },
    { href: "/compare/", name: "Two documents", about: "The passages that lie closest to each other" },
    { href: "/graph/", name: "Knowledge graph", about: "How the documents relate" },
  ] },
  { part: "Keep", pages: [
    { href: "/projects/", name: "Projects", about: "Checked claims, passages and notes, ready to export" },
    { href: "/history/", name: "History", about: "Everything checked in this browser" },
  ] },
  { part: "Question the machine", pages: [
    { href: "/evaluation/", name: "How often it is right", about: "Results, calibration and every mistake" },
    { href: "/benchmark/", name: "The benchmark", about: "All 273 test claims" },
    { href: "/review/", name: "Label review", about: "Judge the labels yourself, without seeing them first" },
  ] },
  { part: "Connect", pages: [
    { href: "/developers/", name: "API and extension", about: "Keys, endpoints and the browser extension" },
    { href: "/settings/", name: "Settings", about: "Appearance, stored data and the models in use" },
  ] },
];
export const PAGES = CONTENTS.flatMap((c) => c.pages.map((p) => ({ ...p, part: c.part })));
