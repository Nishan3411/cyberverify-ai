import type { Metadata } from "next";
import { REPO } from "~/components/repo";

export const metadata: Metadata = { title: "Run it", description: "Install CyberVerify AI, check your first claim, use the API and the browser extension." };
const D = `${REPO}/blob/main/docs`, settings: [string, string][] = [
  ["CYBERVERIFY_PORT", "7250"], ["CYBERVERIFY_HOST", "127.0.0.1"], ["CYBERVERIFY_ALLOWED_HOSTS", "127.0.0.1,localhost. Names under which the server may be reached."], ["CYBERVERIFY_WEB_RATE_PER_MINUTE", "20 checks from one address, without a key"], ["CYBERVERIFY_KEY_RATE_PER_MINUTE", "30, for new API keys"], ["CYBERVERIFY_OWNER_TOKEN", "none. A random one is printed at the first start."], ["CYBERVERIFY_SECURE_COOKIES", "false. Set it to true behind HTTPS."], ["CYBERVERIFY_TRUST_PROXY", "false. Set it to true behind your own reverse proxy."],
];

export default function Docs() {
  return (
    <article className="page">
      <header><h1>Run it yourself</h1><p className="lede">You need uv, Node.js 26, 16 GB of memory and about 5 GB of disk space. The build downloads the documents and 2 GB of models once.</p></header>
      <nav className="toc" aria-label="On this page"><a href="#start">Start</a><a href="#first">First claim</a><a href="#claims">What makes a good claim</a><a href="#read">Reading a result</a><a href="#api">API</a><a href="#extension">Browser extension</a><a href="#settings">Settings</a></nav>
      <section id="start"><h2>Start</h2><pre tabIndex={0}>{`git clone ${REPO}
cd cyberverify-ai
uv venv --python 3.12 .venv
uv pip install --python .venv/bin/python -r requirements.txt
.venv/bin/python -m cyberverify build
(cd frontend && npm ci && npm run build)
.venv/bin/python -m cyberverify serve   # http://127.0.0.1:7250`}</pre><p>The first start prints an owner token. You need it for API keys and the label review, not for checking claims.</p></section>
      <section id="first"><h2>First claim</h2><ol className="steps"><li><b>Write a sentence</b> and press Enter. A check takes about a second on a recent laptop.</li><li><b>Follow a citation.</b> A click on [A] to [E] shows the sentence that counted, inside its passage. “Read in context” opens the whole document beside it.</li><li><b>Open “How this was found”</b> to see all candidates of both searches, and what each search method would have answered.</li><li><b>Save it to a project</b> with your notes, and export the project as Markdown.</li></ol></section>
      <section id="claims"><h2>What makes a good claim</h2><p>One general statement in English, with one idea. “MD5 is a safe way to store passwords” works. “We use MD5” does not, because no document knows your systems. Questions are refused. In a whole text, headings and questions are skipped.</p></section>
      <section id="read"><h2>Reading a result</h2><dl className="terms-list"><div><dt>Supported or refuted</dt><dd>At least one passage is relevant and clear enough. Read it. The confidence tends to be too high.</dd></div><div><dt>The sources conflict</dt><dd>Strong passages stand on both sides, and they are too close to call. Both are shown.</dd></div><div><dt>Not enough evidence</dt><dd>No passage settles it. The claim can still be true.</dd></div></dl></section>
      <section id="api"><h2>API</h2><p>Create a key under “API and extension”, or with <code>python -m cyberverify keys create my-tool</code>.</p><pre tabIndex={0}>{`curl http://127.0.0.1:7250/v1/verify \\
  -H "Authorization: Bearer $CYBERVERIFY_KEY" \\
  -H "Content-Type: application/json" \\
  -d '{"claim": "MD5 is a safe way to store passwords."}'`}</pre><p><code>/v1/verify-text</code> checks up to 8 statements of a text, and <code>/v1/search</code> returns passages. The server has a full reference at <code>/docs</code>.</p></section>
      <section id="extension"><h2>Browser extension</h2><p>Select a sentence on any page and check it from the context menu. Open <code>chrome://extensions</code>, turn on developer mode, load the <code>extension</code> folder, and enter the address of your server and a key. It is not in the Chrome Web Store.</p></section>
      <section id="settings"><h2>Settings</h2><dl className="terms-list">{settings.map(([k, v]) => <div key={k}><dt><code>{k}</code></dt><dd>{v}</dd></div>)}</dl><p>HTTPS, containers and backups are in the <a href={`${D}/DEPLOYMENT.md`}>deployment guide</a>. How it all works is in the <a href={`${D}/ARCHITECTURE.md`}>architecture notes</a>.</p></section>
    </article>
  );
}
