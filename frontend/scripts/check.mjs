// Checks a running CyberVerify in a real browser: errors on every page, overflow at every supported size,
// accessibility rules in both themes, and the main tasks.
//   BASE=http://127.0.0.1:7250 OWNER_TOKEN=... npm run check
// It answers one label review and creates one API key, so use a server with its own CYBERVERIFY_STATE_DIR.
// Raise CYBERVERIFY_WEB_RATE_PER_MINUTE there, because this asks for more than a person does.
import { AxeBuilder } from "@axe-core/playwright";
import { chromium } from "@playwright/test";

const base = process.env.BASE ?? "http://127.0.0.1:7250", problems = [];
const sizes = [[1920, 1080], [1728, 1117], [1512, 982], [1440, 900], [1366, 768], [1280, 800], [1024, 768], [768, 1024], [430, 932], [390, 844], [375, 812]];
const browser = await chromium.launch();
const settle = (page) => page.waitForFunction(() => document.querySelector("h1, h2") && !document.querySelector(".loading, .status"), null, { timeout: 30000 });
const open = async (path, options = {}) => {
  const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 }, reducedMotion: "reduce", colorScheme: "light", ...options })).newPage();
  page.on("pageerror", (e) => problems.push(`${path}: ${e.message}`));
  page.on("console", (m) => { if (m.type() === "error" && !/ 4\d\d /.test(m.text())) problems.push(`${path}: ${m.text().slice(0, 300)}`); });
  await page.goto(base + path);
  await page.waitForTimeout(150);
  await settle(page).catch(() => problems.push(`${path}: still loading after 30 seconds`));
  return page;
};
const axe = async (page, where) => {
  await page.evaluate(() => scrollTo(0, 0)); // the top bar must not lie over what is measured
  const { violations } = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21aa", "wcag22aa"]).analyze();
  for (const v of violations) problems.push(`${where}: ${v.id}, ${v.help}: ${v.nodes.slice(0, 3).map((n) => `${n.target.join(" ")} ${n.any[0]?.message ?? ""}`).join(" | ")}`);
};
const claim = (text) => `/?claim=${encodeURIComponent(text)}&run=1`, HASH = "owasp:Password_Storage_Cheat_Sheet";
const pages = ["/", claim("Parameterized queries prevent SQL injection."), claim("HTTPS guarantees that a website is trustworthy."), claim("The average ransomware payment doubled last year."), "/research/", "/search/", "/search/?q=session+cookie+flags", "/search/?q=session+cookie+flags&view=side",
  "/library/", `/library/?doc=${HASH}`, "/library/?doc=cwe:79", "/compare/", `/compare/?left=${HASH}&right=nist-800-63b:passwords`, "/graph/", `/graph/?doc=${HASH}`, "/graph/?view=list", "/projects/", "/history/", "/benchmark/", "/evaluation/", "/review/", "/developers/", "/settings/", "/nowhere"];
const queue = [...pages];
const looks = async () => {
  for (let path = queue.shift(); path; path = queue.shift()) {
    const page = await open(path);
    await axe(page, path);
    await page.evaluate(() => { document.documentElement.dataset.theme = "dark"; });
    await axe(page, `${path} dark`);
    for (const [width, height] of sizes) {
      await page.setViewportSize({ width, height });
      await page.waitForTimeout(80);
      const over = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
      if (over > 0) problems.push(`${path} at ${width}: ${over}px too wide`);
    }
    await axe(page, `${path} phone`);
    await page.context().close();
  }
};

let done = 0;
const step = async (name, f) => { try { await f(); done++; } catch (e) { problems.push(`${name}: ${e.message.split("\n").slice(0, 4).join(" ")}`); } };
const expect = (ok, text) => { if (!ok) throw new Error(text); };
const toast = (p, text) => p.locator(".toast[data-on]", { hasText: text });
const download = async (p, name) => { const [file] = await Promise.all([p.waitForEvent("download"), p.getByRole("button", { name }).click()]); return file.suggestedFilename(); };

const claims = async () => {
  const p = await open("/");
  await step("a claim: type it, follow a citation, read it in its document", async () => {
    await p.getByLabel("Write down a security claim").fill("Users should be forced to change their password every 90 days.");
    await p.keyboard.press("Enter");
    await p.getByRole("heading", { name: "Refuted" }).waitFor();
    await p.locator(".cites button").nth(1).click();
    await p.locator("#leaf-1[data-on]").waitFor();
    expect(await p.locator("#leaf-1 mark").evaluate((m) => { const r = m.getBoundingClientRect(); return r.top > 50 && r.bottom < innerHeight; }), "the quoted sentence is not in view");
    const quote = await p.locator("#leaf-1 mark").innerText();
    await p.locator("#leaf-1").getByRole("button", { name: "Read in context" }).click();
    await p.locator(".reader mark").waitFor();
    expect((await p.locator(".reader mark").innerText()) === quote, "the document marks another sentence");
    await axe(p, "a document beside a result");
    await p.keyboard.press("Escape");
    await p.locator(".reader").waitFor({ state: "detached" });
  });
  await step("how it was found, in three views", async () => {
    await p.getByRole("button", { name: "How this was found" }).click();
    await p.locator(".converge").waitFor();
    await axe(p, "the search");
    await p.getByRole("tab", { name: "Four methods compared" }).click();
    expect((await p.locator(".methods section").count()) === 4, "not four methods");
    await p.keyboard.press("ArrowRight");
    await p.getByRole("button", { name: /^Show all/ }).click();
    expect((await p.locator(".how tbody tr").count()) > 50, "not all candidates");
    await axe(p, "all candidates");
  });
  await step("save to a project, open it from there, export it", async () => {
    await p.getByRole("button", { name: "Save to a project" }).click();
    await axe(p, "the save dialog");
    await p.getByLabel("New project").fill("Password policy");
    await p.getByRole("button", { name: "Create and save" }).click();
    await toast(p, "Password policy").waitFor();
    await p.locator(".contents").getByRole("link", { name: "Projects" }).click();
    await p.getByRole("button", { name: "Password policy" }).click();
    await p.getByLabel("Notes").fill("A note");
    await axe(p, "a project");
    expect((await download(p, "Download report")).endsWith(".md"), "no report");
    await p.locator(".project-claims a").click();
    await p.getByRole("heading", { name: "Refuted" }).waitFor();
    await p.goBack();
    await p.getByRole("heading", { name: "Password policy" }).waitFor();
    expect((await p.getByLabel("Notes").inputValue()) === "A note", "the note is gone");
  });
  await step("history: export, remove, undo", async () => {
    await p.locator(".contents").getByRole("link", { name: "History" }).click();
    expect((await download(p, "Export CSV")).endsWith(".csv"), "no CSV");
    const rows = p.locator("tbody tr"), n = await rows.count();
    await rows.first().getByRole("button", { name: /^Actions/ }).click();
    await axe(p, "a row menu");
    await p.getByRole("menuitem", { name: "Remove" }).click();
    await p.waitForFunction((k) => document.querySelectorAll("tbody tr").length === k, n - 1);
    await p.getByRole("button", { name: "Undo" }).click();
    await p.waitForFunction((k) => document.querySelectorAll("tbody tr").length === k, n);
  });
  await step("nothing is found, and that is said plainly", async () => {
    await p.goto(base + claim("The average ransomware payment doubled last year."));
    await p.getByRole("heading", { name: "Not enough evidence" }).waitFor();
    await p.getByText("it does not mean that the claim is false").waitFor();
  });
  await step("a link from outside fills the box but starts nothing", async () => {
    const q = await (await browser.newContext()).newPage();
    await q.goto(base + claim("MD5 is a safe way to store passwords."), { referer: "https://elsewhere.example/" });
    await q.waitForTimeout(700);
    expect((await q.locator("#claim").inputValue()).startsWith("MD5") && !(await q.locator(".ruling, .loading").count()), "the claim was checked without being asked");
  });
};
const texts = async () => {
  const p = await open("/research/");
  await step("a text: statements are marked where they stand", async () => {
    await p.getByRole("button", { name: "Use the sample text" }).click();
    await p.getByRole("button", { name: "Check the text" }).click();
    await p.locator(".said").first().waitFor({ timeout: 40000 });
    expect((await p.locator(".said").count()) === 6, "not six statements");
    await p.locator(".said").nth(3).focus();
    await p.keyboard.press("Enter");
    await p.locator(".ruling .claim", { hasText: "HTTPS guarantees" }).waitFor();
    await axe(p, "a checked text");
    await p.getByRole("button", { name: "Save as a project" }).click();
    await toast(p, "Our new password rules").waitFor();
  });
  await step("two documents: choose by typing", async () => {
    await p.locator(".contents").getByRole("link", { name: "Two documents" }).click();
    await p.getByLabel("First document").fill("cwe-79");
    await p.locator("[role=option]").first().waitFor();
    await axe(p, "a list of titles");
    await p.keyboard.press("Enter");
    await p.getByLabel("Second document").fill("cross site scripting prevention");
    await p.keyboard.press("Enter");
    await p.locator(".pairs article").first().waitFor();
  });
  await step("the map: open a document and follow a relation", async () => {
    await p.locator(".contents").getByRole("link", { name: "Knowledge graph" }).click();
    await p.getByLabel("Find a document").fill("session management");
    await p.locator("[role=option]").first().waitFor();
    await p.keyboard.press("Enter");
    await p.locator(".graph aside h3", { hasText: "relation" }).waitFor();
    const was = p.url(); // two sources have a document with this title, so the title would not tell
    await p.locator(".graph aside li button").first().click();
    await p.waitForFunction((u) => location.href !== u, was);
    await p.getByRole("button", { name: "Read", exact: true }).click();
    await p.locator(".reader .doc-text").waitFor();
  });
  await step("the palette finds documents and checks a sentence", async () => {
    await p.keyboard.press("ControlOrMeta+k");
    await p.getByRole("combobox", { name: "Page, document or claim" }).fill("CWE-89");
    await p.locator(".palette-hits li", { hasText: "MITRE CWE" }).first().waitFor();
    await axe(p, "the palette");
    await p.getByRole("combobox", { name: "Page, document or claim" }).fill("Parameterized queries prevent SQL injection.");
    await p.keyboard.press("Enter");
    await p.getByRole("heading", { name: "Supported" }).waitFor();
  });
};
const owner = async () => {
  const p = await open("/review/");
  await step("owner: judge a label, then see the proposed one", async () => {
    await p.getByLabel("Owner token").fill(process.env.OWNER_TOKEN ?? "");
    await p.getByRole("button", { name: "Sign in" }).click();
    await p.locator(".ballot").waitFor({ timeout: 30000 });
    expect(!(await p.locator(".reveal").count()) || (await p.locator(".desk aside").innerText()).includes("answered"), "the label was visible before an answer");
    await axe(p, "the review desk");
    await p.locator(".ballot label", { hasText: "Supported" }).click();
    await p.getByRole("button", { name: /my answer/ }).click();
    await p.locator(".reveal").waitFor();
    await axe(p, "a revealed label");
  });
  await step("owner: create a key and use it", async () => {
    await p.locator(".contents").getByRole("link", { name: "API and extension" }).click();
    await p.getByLabel("Name of the new key").fill("browser check");
    await p.getByRole("button", { name: "Create key" }).click();
    const key = await p.locator(".secret code").innerText();
    await axe(p, "a new key");
    const r = await p.request.post(`${base}/v1/search`, { headers: { Authorization: `Bearer ${key}` }, data: { query: "salted hash", k: 1 } });
    expect(r.ok(), `the key does not work: ${r.status()}`);
    await p.locator("tr", { hasText: "browser check" }).getByRole("button", { name: "Revoke" }).first().click();
    await p.getByRole("button", { name: "Revoke for good" }).click();
    await p.locator("tr", { hasText: "Revoked" }).first().waitFor();
  });
  await step("benchmark: only the mistakes, and one of them in full", async () => {
    await p.locator(".contents").getByRole("link", { name: "The benchmark" }).click();
    await p.getByLabel("Result").selectOption("wrong");
    await p.waitForFunction(() => { const r = [...document.querySelectorAll("tbody tr")]; return r.length > 2 && r.every((x) => x.textContent.includes("differs")); });
    await p.locator("tbody button").first().click();
    await p.getByText("Reason for the label:").waitFor();
    await axe(p, "an open claim");
  });
  await step("settings stay after a reload", async () => {
    await p.locator(".contents").getByRole("link", { name: "Settings" }).click();
    await p.getByRole("button", { name: "Dark" }).click();
    await p.getByRole("button", { name: "Large" }).click();
    await p.reload();
    await p.waitForFunction(() => document.documentElement.dataset.theme === "dark" && document.documentElement.dataset.size === "large");
  });
};
const phone = async () => {
  const p = await open("/", { viewport: { width: 390, height: 844 }, hasTouch: true, isMobile: true });
  await step("phone: menu, claim, document", async () => {
    await p.getByRole("button", { name: "Contents" }).tap();
    await p.locator(".contents").getByRole("link", { name: "Library" }).tap();
    await p.getByLabel("Title or number").fill("CWE-352");
    await p.locator("tbody button").first().tap();
    await p.locator(".doc-text").waitFor();
    await p.getByRole("button", { name: "Contents" }).tap();
    await p.locator(".contents").getByRole("link", { name: "A claim" }).tap();
    await p.locator(".examples button").first().tap();
    await p.locator(".ruling").waitFor();
    await p.locator(".leaf .quiet").first().tap();
    await p.locator(".reader mark").waitFor();
    await axe(p, "a document on a phone");
    await p.getByRole("button", { name: "Close the document" }).tap();
    await p.locator(".reader").waitFor({ state: "detached" });
  });
};
const began = Date.now();
await Promise.all([looks(), looks(), looks(), looks(), claims(), texts(), owner(), phone()]);
await browser.close();
console.log(problems.length ? [...new Set(problems)].join("\n") : `${pages.length} views at ${sizes.length} sizes, accessibility rules in both themes and ${done} tasks: no problems.`);
console.log(`${Math.round((Date.now() - began) / 1000)} s`);
process.exit(problems.length ? 1 : 0);
