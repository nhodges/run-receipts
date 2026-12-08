import { test } from "node:test";
import assert from "node:assert/strict";
import { foldReceipt } from "../extension/lib/fold.ts";
import { renderReceiptHtml } from "../extension/lib/html.ts";
import { renderLiveHtml } from "../extension/lib/live.ts";
import { checkAccess } from "../extension/lib/access.ts";
import { golden, loadDir, stream } from "./helpers.ts";

const hostile = '<img src=x onerror=alert(1)></script><script>alert(2)</script>';

function hostileReceipt() {
  return foldReceipt([
    stream("s_root", [
      ["session.started", { runtime: { agentName: `bad<b>agent` } }],
      ["delivery.consumed", { parts: [{ kind: "text", text: `Task ${hostile}` }] }],
      ["content.completed", { kind: "text", phase: "narration", value: `note ${hostile} @dana` }, { runId: "r" }],
      ["call.requested", { callId: "c", capability: { kind: "tool", name: "bash" }, input: { command: `echo "${hostile}"` }, owner: { runId: "r" } }],
      ["call.settled", { callId: "c", outcome: "completed", output: { exitCode: 0, stdout: "" } }],
      ["call.requested", { callId: "l", capability: { kind: "tool", name: "web_fetch" }, input: { url: "javascript:alert(3)" }, owner: { runId: "r2" } }],
      ["call.settled", { callId: "l", outcome: "completed", output: {} }],
      ["turn.settled", { turnId: "turn_0", outcome: "completed" }],
    ]),
  ], { final: true });
}

test("static receipt is self-contained: CSP forbids all network, no external resources", () => {
  const html = renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true }), { timeZone: "UTC" });
  assert.match(html, /Content-Security-Policy" content="default-src 'none'/);
  assert.doesNotMatch(html, /<(link|img|iframe|object|embed)\b/i);
  assert.doesNotMatch(html, /\bsrc=/i);
  assert.doesNotMatch(html, /url\(/i);
  assert.doesNotMatch(html, /@import/i);
  // the only absolute URLs are chip links (PR) — anchors, never loaded
  const urls = [...html.matchAll(/https?:\/\/[^"'\s<>]+/g)].map((m) => m[0]);
  assert.ok(urls.every((u) => u.startsWith("https://github.com/acme/invoicing/pull/")), urls.join(" "));
  assert.match(html, /target="_blank" rel="noopener noreferrer"/);
});

test("hostile text is escaped everywhere, including the embedded JSON", () => {
  const html = renderReceiptHtml(hostileReceipt(), { timeZone: "UTC" });
  assert.ok(!html.includes("<img src=x"));
  assert.ok(!html.includes("<script>alert(2)"));
  assert.ok(!html.includes("<b>agent"));
  const json = html.slice(html.indexOf('id="rr-data">'), html.indexOf("</script>", html.indexOf('id="rr-data">')));
  assert.ok(!json.includes("</script"), "JSON cannot close its script element");
  assert.ok(!/href="javascript:/i.test(html), "non-http links are dropped");
  assert.match(html, /<span class="m">@dana<\/span>/);
});

test("receipt markup shows fork, merge, note, failure and phases", () => {
  const html = renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true }), { timeZone: "UTC" });
  assert.match(html, /<h2>Plan<\/h2>[\s\S]*<h2>Build<\/h2>[\s\S]*<h2>Test<\/h2>/);
  assert.match(html, /class="rr-row k-fork s-done"/);
  assert.equal((html.match(/class="rr-row k-merge s-done"/g) ?? []).length, 2);
  assert.match(html, /<blockquote class="rr-note">/);
  assert.match(html, /<span class="rr-badge fail">2 of 9 failed<\/span>/);
  assert.match(html, /<span class="rr-count" role="status" aria-live="polite">18 events<\/span>/);
  assert.match(html, /<span class="rr-sr">Edit: <\/span>/);
  assert.match(html, /<time datetime="2026-12-08T16:53:49/);
  assert.match(html, /<h2>Ship<\/h2>/);
  assert.match(html, /<summary>Failing tests<\/summary><pre>✖ tax-inclusive/);
  // fork/merge curves are drawn in the gutter
  assert.ok((html.match(/<path /g) ?? []).length >= 4);
  assert.match(html, /prefers-reduced-motion:reduce/);
  assert.match(html, /prefers-color-scheme:dark/);
});

test("golden: rendered receipt HTML for the recorded run", () => {
  golden("coding-run.receipt.html", renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true, agentName: "Atlas" }), { timeZone: "UTC" }));
});

test("live page only talks to its own origin", () => {
  const html = renderLiveHtml({ sessionId: "session_abc123", timeZone: "UTC" });
  assert.match(html, /default-src 'none'; connect-src 'self'/);
  assert.match(html, /"base":"\/eve\/v1\/receipts"/);
  assert.doesNotMatch(html, /\bsrc=["']?http/i);
});

test("routes are local-only by default; token mode needs the token", () => {
  const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });
  assert.equal(checkAccess(req("http://127.0.0.1:2000/eve/v1/receipts/s"), { access: "local" }), undefined);
  assert.equal(checkAccess(req("http://localhost:2000/eve/v1/receipts/s"), { access: "local" }), undefined);
  assert.equal(checkAccess(req("https://agent.example.com/eve/v1/receipts/s"), { access: "local" })?.status, 404);
  assert.equal(checkAccess(req("https://a.example/x"), { access: "token", token: "t0ken-value" })?.status, 404);
  assert.equal(checkAccess(req("https://a.example/x?token=t0ken-value"), { access: "token", token: "t0ken-value" }), undefined);
  assert.equal(checkAccess(req("https://a.example/x", { authorization: "Bearer t0ken-value" }), { access: "token", token: "t0ken-value" }), undefined);
  assert.equal(checkAccess(req("https://a.example/x", { authorization: "Bearer nope" }), { access: "token", token: "t0ken-value" })?.status, 404);
  assert.equal(checkAccess(req("https://a.example/x"), { access: "public" }), undefined);
  const prev = process.env.NODE_ENV;
  process.env.NODE_ENV = "production";
  try {
    assert.equal(checkAccess(req("http://127.0.0.1:2000/x"), { access: "local" })?.status, 404);
  } finally {
    process.env.NODE_ENV = prev;
  }
});

test("an unknown time zone falls back to the host zone instead of throwing", async () => {
  const { formatTime } = await import("../extension/lib/render.ts");
  assert.ok(formatTime("2026-12-08T09:12:05Z", { timeZone: "Not/AZone" }).length > 0);
  assert.ok(formatTime("2026-12-08T09:12:05Z", { timeZone: "" }).length > 0);
});

test("outcome line notes failed steps that happened earlier in a completed run", () => {
  const html = renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true }), { timeZone: "UTC" });
  assert.match(html, /Completed · tests: 9 passed · 1 failed step along the way/);
});

test("token access: an empty ?token= does not shadow a valid Bearer header", () => {
  const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });
  const cfg = { access: "token" as const, token: "s3cret-test-value-123" };
  assert.equal(checkAccess(req("http://x.test/r?token=", { authorization: "Bearer s3cret-test-value-123" }), cfg), undefined);
  assert.equal(checkAccess(req("http://x.test/r?token=wrong"), cfg)?.status, 404);
});
