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

function evidence(item) {
  const start = item.passage.indexOf(item.quote);
  const quote = element("blockquote", "", ...(start < 0 ? [item.quote] : [element("mark", "", item.quote)]));
  const link = safeLink(item.quote_url);
  const title = `${item.title}, ${item.section}`;
  const source = link ? element("a", "", title) : element("span", "", title);
  if (link) Object.assign(source, { href: link, target: "_blank", rel: "noreferrer" });
  return element("li", "", element("strong", item.stance, STANCES[item.stance] ?? item.stance), quote, source);
}

function finding(result) {
  const headline = summarise(result);
  return element(
    "article", "",
    element("p", "claim", result.claim),
    element("h2", headline.tone, headline.title),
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
