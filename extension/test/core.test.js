import assert from "node:assert/strict";
import { test } from "node:test";
import { check, cleanSelection, normaliseServer, requestFor, safeLink, summarise } from "../lib/core.js";

const settings = { server: "http://127.0.0.1:7250", key: "cv_test" };
const reply = (status, body, headers = {}) => async () => new Response(JSON.stringify(body), { status, headers });

test("cleanSelection collapses spaces, keeps line breaks and limits the length", () => {
  assert.equal(cleanSelection("  MD5 \u00a0 is\t safe \n\n for  passwords "), "MD5 is safe\nfor passwords");
  assert.equal(cleanSelection(undefined), "");
  assert.equal(cleanSelection("a".repeat(9000)).length, 8000);
});

test("one sentence is verified as a claim, more are sent as a text", () => {
  assert.equal(requestFor("TLS 1.3 removed static RSA key exchange.").path, "/v1/verify");
  assert.equal(requestFor("MD5 is safe. SHA-1 is safe too.").path, "/v1/verify-text");
  assert.equal(requestFor("First line\nSecond line").path, "/v1/verify-text");
  assert.equal(requestFor("word ".repeat(100)).path, "/v1/verify-text");
});

test("normaliseServer keeps the origin and refuses plain http to other computers", () => {
  assert.equal(normaliseServer(" https://verify.example.org/path?x=1 "), "https://verify.example.org");
  assert.equal(normaliseServer("http://localhost:7250/"), "http://localhost:7250");
  assert.throws(() => normaliseServer("http://verify.example.org"), /https/);
  assert.throws(() => normaliseServer("http://127.0.0.1.evil.example"), /https/);
  assert.throws(() => normaliseServer("javascript:alert(1)"), /https/);
  assert.throws(() => normaliseServer("127.0.0.1"), /full address/);
});

test("check sends the key in a header and unwraps both response shapes", async () => {
  let seen;
  const fetcher = async (url, init) => { seen = { url, init }; return new Response(JSON.stringify({ verdict: "REFUTES" })); };
  assert.deepEqual(await check("MD5 is safe for passwords.", settings, fetcher), [{ verdict: "REFUTES" }]);
  assert.equal(seen.url, "http://127.0.0.1:7250/v1/verify");
  assert.equal(seen.init.headers.Authorization, "Bearer cv_test");
  assert.equal(seen.init.credentials, "omit");
  assert.deepEqual(await check("One thing. Two things.", settings, reply(200, { results: [1, 2] })), [1, 2]);
});

test("check explains every failure", async () => {
  await assert.rejects(check("", settings), /Select or type/);
  await assert.rejects(check("A claim here.", { ...settings, key: "" }), /API key/);
  await assert.rejects(check("A claim here.", settings, async () => { throw new TypeError("failed"); }), /No answer from/);
  await assert.rejects(check("A claim here.", settings, reply(429, {}, { "Retry-After": "12" })), /in 12 seconds/);
  await assert.rejects(check("A claim here.", settings, reply(401, {})), /did not accept the API key/);
  await assert.rejects(check("A claim here.", settings, reply(422, { detail: "This is a question." })), /This is a question/);
  await assert.rejects(check("A claim here.", settings, async () => new Response("oops", { status: 502 })), /status 502/);
});

test("a close call between sources is reported as a conflict", () => {
  assert.equal(summarise({ verdict: "SUPPORTS", confidence: 0.51, conflicting_evidence: true }).title, "The sources conflict");
  assert.equal(summarise({ verdict: "SUPPORTS", confidence: 0.51, conflicting_evidence: true }).tone, "CONFLICT");
  assert.equal(summarise({ verdict: "SUPPORTS", confidence: 0.9, conflicting_evidence: true }).title, "Supported");
  assert.equal(summarise({ verdict: "NOT_ENOUGH_INFO", confidence: 0.5, conflicting_evidence: false }).title, "Not enough evidence");
});

test("only https links become clickable", () => {
  assert.equal(safeLink("https://cwe.mitre.org/data/definitions/79.html"), "https://cwe.mitre.org/data/definitions/79.html");
  assert.equal(safeLink("javascript:alert(1)"), null);
  assert.equal(safeLink("not a url"), null);
});
