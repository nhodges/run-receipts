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
  // both sub-agents return into one merge row with one dot
  assert.equal((html.match(/class="rr-row k-merge s-done"/g) ?? []).length, 1);
  assert.match(html, /<blockquote class="rr-note">/);
  assert.match(html, /<span class="rr-count" role="status" aria-live="polite">17 events<\/span>/);
  assert.match(html, /<span class="rr-sr">Edit: <\/span>/);
  assert.match(html, /<time datetime="2026-12-08T16:53:49/);
  assert.match(html, /<h2>Ship<\/h2>/);
  // fork/merge curves are drawn in the gutter: two branches out, two back
  assert.equal((html.match(/<path class="rail"/g) ?? []).length, 4);
  assert.match(html, /prefers-reduced-motion:reduce/);
  assert.match(html, /prefers-color-scheme:dark/);
});

test("a failed row is one line: the red badge is the disclosure for its details", () => {
  const html = renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true }), { timeZone: "UTC" });
  assert.match(html, /<details class="rr-more"><summary title="Failing tests"><span class="rr-badge fail">2 of 9 failed<\/span><span class="rr-sr"> Failing tests<\/span><\/summary><pre>✖ tax-inclusive/);
  assert.doesNotMatch(html, /<details class="rr-more" open/);
  // no row-wide red panel or stripe: the row keeps the ordinary surface, only its dot and badge are red
  assert.doesNotMatch(html, /\.rr-row\.s-failed \.rr-main/);
  assert.match(html, /<circle class="rr-dot fail"/);
});

test("agent marks are a dot matrix derived from the agent's name", async () => {
  const { glyphCells } = await import("../extension/lib/render.ts");
  for (const name of ["Atlas", "Reviewer", "Docs", "Builder", "", "a", "Zoë 🤖"]) {
    const cells = glyphCells(name);
    assert.equal(cells.length, 9);
    const lit = cells.filter(Boolean).length;
    assert.ok(lit >= 4 && lit <= 6, `${name}: ${lit} cells`);
    assert.deepEqual(glyphCells(name), cells, "same name, same mark");
  }
  const key = (name: string) => glyphCells(name).map(Number).join("");
  assert.equal(new Set(["Atlas", "Reviewer", "Docs"].map(key)).size, 3, "the demo's agents get different marks");
  const html = renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true, agentName: "Atlas" }), { timeZone: "UTC" });
  const marks = [...html.matchAll(/<svg class="rr-mark" style="--c:var\(--a(\d)\)" viewBox="0 0 12 12" aria-hidden="true">((?:<rect [^>]+>)+)<\/svg><b class="rr-agent">([^<]+)<\/b>/g)];
  assert.ok(marks.length >= 17);
  const byAgent = new Map<string, Set<string>>();
  for (const [, slot, rects, name] of marks) byAgent.set(name!, (byAgent.get(name!) ?? new Set()).add(`${slot}:${rects}`));
  assert.deepEqual([...byAgent.keys()].sort(), ["Atlas", "Docs", "Reviewer"]);
  assert.ok([...byAgent.values()].every((v) => v.size === 1), "one mark and colour per agent");
  // the agent colour appears only in the mark: the rail is one colour, set in CSS
  assert.doesNotMatch(html, /<(line|path|circle)[^>]*var\(--a\d\)/);
});

test("the rail gutter keeps the same width before and after a fork", async () => {
  const { renderParts, gutterWidthFor } = await import("../extension/lib/render.ts");
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const widths = new Set<number>();
  for (let n = 1; n <= full.entries.length; n++) widths.add(renderParts({ ...full, working: true, entries: full.entries.slice(0, n) }).gutterWidth);
  assert.deepEqual([...widths], [gutterWidthFor(3)]);
  assert.equal(gutterWidthFor(1), gutterWidthFor(3));
  assert.ok(gutterWidthFor(4) > gutterWidthFor(3), "a fourth lane still gets room");
  assert.match(renderLiveHtml({ sessionId: "session_abc123" }), new RegExp(`--rr-gutter:${gutterWidthFor(1)}px`));
});

test("every row shows its time at minute resolution", () => {
  const receipt = foldReceipt(loadDir("coding-run"), { final: true });
  const html = renderReceiptHtml(receipt, { timeZone: "UTC" });
  const times = [...html.matchAll(/<time datetime="[^"]+"([^>]*)>([^<]*)<\/time>/g)];
  assert.equal(times.length, receipt.entries.length);
  for (const [, attrs, text] of times) {
    assert.equal(attrs, "", "no hidden repeats");
    assert.match(text!, /^\d{1,2}:\d\d [AP]M$/);
  }
  assert.doesNotMatch(html, /time\.same/);
});

test("lanes are drawn dot to dot and stop at their latest dot", async () => {
  const { renderParts } = await import("../extension/lib/render.ts");
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const forkAt = full.entries.findIndex((e) => e.kind === "fork");
  // right after the hand-off no sub-agent has done anything: no branches yet, and no tail below the newest dot
  const early = renderParts({ ...full, working: true, entries: full.entries.slice(0, forkAt + 1) });
  assert.doesNotMatch(early.rows.map((r) => r.gutter).join(""), /<path/);
  const last = early.rows[early.rows.length - 1]!;
  assert.doesNotMatch(last.gutter, /y2="100%"/);
  assert.doesNotMatch(early.rows.map((r) => r.gutter).join(""), /dash/);
  // every piece of rail names the row whose arrival created it
  const parts = renderParts(full);
  const keys = new Set(parts.rows.map((r) => r.key));
  const owners = [...parts.rows.map((r) => r.gutter).join("").matchAll(/class="rail" data-seg="([^"]+)"/g)].map((m) => m[1]!);
  assert.ok(owners.length > 20);
  assert.ok(owners.every((o) => keys.has(o)));
  // one merge row, one dot, both branches bending into it
  const merge = parts.rows.find((r) => r.cls.includes("k-merge"))!;
  assert.equal((merge.gutter.match(/<path /g) ?? []).length, 2);
  assert.equal((merge.gutter.match(/class="rr-dot /g) ?? []).length, 1);
});

test("the header shows the count for a settled receipt and takes a live status", async () => {
  const { renderParts } = await import("../extension/lib/render.ts");
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  assert.equal(renderParts(full).count, "17 events");
  assert.match(renderParts({ ...full, working: true }).head, /class="rr-count is-working"[^>]*>Working</);
  assert.match(renderParts({ ...full, working: true }, { status: { text: "6 events", working: false } }).head, /class="rr-count"[^>]*>6 events</);
});

test("golden: rendered receipt HTML for the recorded run", () => {
  golden("coding-run.receipt.html", renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true, agentName: "Atlas" }), { timeZone: "UTC" }));
});

test("live page keeps the totals and tools outside the fixed-height card", () => {
  const html = renderLiveHtml({ sessionId: "session_abc123", timeZone: "UTC" });
  const card = html.slice(html.indexOf('<section class="rr-card"'), html.indexOf("</section>"));
  assert.doesNotMatch(card, /rr-foot-slot|rr-tools/);
  assert.match(html, /<\/section>\n<div class="rr-foot-slot"><\/div>\n<div class="rr-tools">/);
  assert.match(html, /--rr-max:482px/);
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
