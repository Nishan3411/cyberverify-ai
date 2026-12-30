import { check, DEFAULT_SERVER, safeLink, STANCES, summarise } from "./lib/core.js";

const $ = (id) => document.getElementById(id);
let latest = 0;

/** Builds elements with text nodes only. Server text is never parsed as HTML. */
function element(tag, className, ...children) {
  const node = document.createElement(tag);
  if (className) node.className = className;
  node.append(...children);
  return node;
}

const SHAPES = {
  SUPPORTS: "M3.500 10.500 8 15.200 16.500 5", REFUTES: "M4.500 4.500l11 11M15.500 4.500l-11 11", RELATED: "M6 10a4 4 0 1 0 8 0 4 4 0 1 0-8 0",
  NOT_ENOUGH_INFO: "M3 10h4M8.500 10h3M13 10h4", CONFLICT: "M3 6.500h11l-3-3M17 13.500H6l3 3",
};

/** The shape says the same as the colour, for readers who cannot tell the colours apart. */
function shape(name, size) {
  const svg = document.createElementNS("http://www.w3.org/2000/svg", "svg"), path = document.createElementNS(svg.namespaceURI, "path");
  for (const [key, value] of Object.entries({ viewBox: "0 0 20 20", width: size, height: size, "aria-hidden": "true" })) svg.setAttribute(key, value);
  path.setAttribute("d", SHAPES[name] ?? SHAPES.RELATED);
  svg.append(path);
  return svg;
}

function evidence(item, index) {
  const start = item.passage.indexOf(item.quote);
  const quote = element("blockquote", "", ...(start < 0 ? [item.quote] : [element("mark", item.stance, item.quote)]));
  const link = safeLink(item.quote_url);
  const title = `${item.title}, ${item.section}`;
  const source = link ? element("a", "", title) : element("span", "", title);
  if (link) Object.assign(source, { href: link, target: "_blank", rel: "noreferrer" });
  const stance = element("span", `stance ${item.stance}`, shape(item.stance, 15), STANCES[item.stance] ?? item.stance);
  return element("li", "", element("span", "letter", `[${"ABCDE"[index]}]`), element("div", "", stance, quote, source));
}

function finding(result) {
  const headline = summarise(result);
  return element(
    "article", "",
    element("p", "claim", result.claim),
    element("h2", headline.tone, shape(headline.tone, 24), headline.title),
    element("p", "fine", headline.detail),
    element("ol", "", ...result.evidence.slice(0, 3).map(evidence)),
  );
}

async function run(text) {
  const turn = ++latest;
  $("results").replaceChildren();
  $("status").className = "";
  $("status").textContent = "Checking the evidence";
  try {
    const { server = DEFAULT_SERVER, key = "" } = await chrome.storage.local.get(["server", "key"]);
    const results = await check(text, { server, key });
    if (turn !== latest) return; // a newer selection replaced this one
    $("results").replaceChildren(...results.map(finding));
    $("status").textContent = "";
  } catch (error) {
    if (turn !== latest) return;
    $("status").className = "error";
    $("status").textContent = error.message;
  }
}

function take(selection) {
  if (!selection?.text) return;
  $("text").value = selection.text;
  void run(selection.text);
}

$("form").addEventListener("submit", (event) => {
  event.preventDefault();
  void run($("text").value);
});
$("settings").addEventListener("click", () => chrome.runtime.openOptionsPage());
chrome.storage.session.onChanged.addListener((changes) => take(changes.selection?.newValue));
take((await chrome.storage.session.get("selection")).selection);
