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
    assert.ok(lit >= 4 && lit <= 7, `${name}: ${lit} cells`);
    assert.deepEqual(glyphCells(name), cells, "same name, same mark");
  }
  // marks may light up to seven of the nine cells, and some names do
  const counts = new Set(Array.from({ length: 400 }, (_, i) => glyphCells(`agent-${i}`).filter(Boolean).length));
  assert.deepEqual([...counts].sort(), [4, 5, 6, 7]);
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

test("fork and merge curves are one smooth cubic with short stems; outer branches sweep longer", async () => {
  const { peel, peelSpan, PEEL_IN, renderParts } = await import("../extension/lib/render.ts");
  for (const [px, x] of [[4, 18], [4, 32], [18, 32], [4, 46]] as const) {
    const [p0, p1, p2, p3] = peel(px, x);
    assert.equal(peel(px, x).length, 4, "one cubic segment");
    // leaves the parent and arrives in its lane vertical
    assert.deepEqual([p0![0], p1![0], p2![0], p3![0]], [px, px, x, x]);
    // control points only ever move down: no flat shelf, no stepping back
    assert.ok(p0![1] < p1![1] && p1![1] < p2![1] && p2![1] < p3![1], JSON.stringify([p0, p1, p2, p3]));
    assert.equal(p3![1] - p0![1], peelSpan((x - px) / 14));
    // sampled along the curve, x and y both advance all the way
    const at = (t: number, k: 0 | 1) => (1 - t) ** 3 * p0![k] + 3 * (1 - t) ** 2 * t * p1![k] + 3 * (1 - t) * t ** 2 * p2![k] + t ** 3 * p3![k];
    for (let i = 1; i <= 20; i++) {
      assert.ok(at(i / 20, 1) > at((i - 1) / 20, 1), "y advances");
      assert.ok(at(i / 20, 0) >= at((i - 1) / 20, 0), "x never doubles back");
    }
  }
  assert.equal(peelSpan(1), 16);
  assert.ok(peelSpan(2) - peelSpan(1) >= 1 && peelSpan(2) - peelSpan(1) <= 4, "the outer branch lands a little after the inner one");
  // a symmetric S: the two handles are equally long, so the bend out of the parent matches the bend into the lane
  const [q0, q1, q2, q3] = peel(4, 32);
  assert.ok(Math.abs((q1![1] - q0![1]) - (q3![1] - q2![1])) < 1e-9);
  assert.equal(peelSpan(-1), peelSpan(1));

  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const parts = renderParts(full);
  const one = /^M[\d.-]+ [\d.-]+ C[\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+ [\d.-]+$/;
  const paths = [...parts.rows.map((r) => r.gutter).join("").matchAll(/<path class="rail"[^>]* d="([^"]+)"/g)].map((m) => m[1]!);
  assert.equal(paths.length, 4);
  for (const d of paths) assert.match(d, one);
  // a 36px row has its dot at 18: the stem under a fork dot and above a merge dot is 8px before the bend starts,
  // which reads as about 10px because the curve leaves the lane gently
  assert.equal(36 - 18 - PEEL_IN, 8);
  const fork = parts.rows.find((r) => r.cls.includes("k-fork"))!;
  assert.match(fork.gutter, new RegExp(`<svg y="-${PEEL_IN}"><line class="rail"[^>]* y1="${18 + PEEL_IN}" y2="100%"/></svg>`));
  const merge = parts.rows.find((r) => r.cls.includes("k-merge"))!;
  assert.match(merge.gutter, new RegExp(`<line class="rail"[^>]* x1="4" x2="4" y1="${PEEL_IN}" y2="18"/>`));
  // the merge is the fork's mirror: same span, ending where the stem starts
  const ys = (d: string) => d.replace(/[MC]/g, " ").trim().split(/\s+/).map(Number).filter((_, i) => i % 2 === 1);
  const forkYs = paths.slice(0, 2).map(ys);
  const mergeYs = [...merge.gutter.matchAll(/<path class="rail"[^>]* d="([^"]+)"/g)].map((m) => ys(m[1]!));
  assert.deepEqual(forkYs.map((y) => y[3]! - y[0]!).sort(), [peelSpan(1), peelSpan(2)]);
  assert.deepEqual(mergeYs.map((y) => y[3]! - y[0]!).sort(), [peelSpan(1), peelSpan(2)]);
  for (const y of mergeYs) assert.equal(y[3], PEEL_IN);
  for (const y of forkYs) assert.equal(y[0], -PEEL_IN);
});

test("the halo is a thin ring that only in-flight rows show; the newest dot stays bright in dark mode", async () => {
  const { renderParts } = await import("../extension/lib/render.ts");
  const { RECEIPT_CSS } = await import("../extension/lib/styles.ts");
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const parts = renderParts(full);
  const row = parts.rows.find((r) => r.entry)!;
  // 5.9 + 2.2/2 = 7px radius: a faint ring 14px across, about 2px thick
  assert.match(row.dot, /^<circle class="rr-halo" cx="\d+" cy="18" r="5\.9"\/><circle class="rr-dot ok" /);
  assert.match(RECEIPT_CSS, /\.rr-halo\{display:none;fill:none;stroke:var\(--rail-run\);stroke-width:2\.2;opacity:\.16;/);
  // shown for a running step or a row the live view marked as working; never just because a row is entering
  assert.match(RECEIPT_CSS, /\.rr-row\.s-running \.rr-halo,\.rr-row\.working \.rr-halo\{display:inline\}/);
  assert.doesNotMatch(RECEIPT_CSS, /\.enter \.rr-halo|\.enter \.rr-mark|\.enter \.rr-dot/);
  // the in-flight dot colour outranks the live view's "newest row" colour (one more class in the selector, and later)
  const newest = RECEIPT_CSS.indexOf(".rr-live .rr-row:last-child .rr-dot.ok:not(.ask){fill:var(--rail-new)}");
  const running = RECEIPT_CSS.indexOf(".rr .rr-row.s-running .rr-dot.ok:not(.ask),.rr .rr-row.working .rr-dot.ok:not(.ask){fill:var(--rail-run)}");
  assert.ok(newest > 0 && running > newest);
  // dark: newest and running dots are the bright blue, older dots the rail blue
  const dark = RECEIPT_CSS.slice(RECEIPT_CSS.indexOf(".rr[data-theme=dark]"), RECEIPT_CSS.indexOf("@media (prefers-color-scheme:dark)"));
  assert.match(dark, /--rail:#0084ff;--rail-new:#47a4ff;--rail-run:#47a4ff;/);
  // each row's dot is a separate part, found verbatim in its gutter, so the live view can hold its colour until the row settles
  for (const r of parts.rows) {
    if (r.entry) assert.equal(r.gutter.split(r.dot).length, 2, r.key);
    else assert.equal(r.dot, "");
  }
});

test("a chip has a tooltip only when it says more than its label", async () => {
  const { entryHtml } = await import("../extension/lib/render.ts");
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const base = full.entries.find((e) => e.chips.length)!;
  const html = (chip: { label: string; title?: string }) => entryHtml({ ...base, detail: undefined, chips: [{ kind: "cmd", ...chip }] }, full, { timeZone: "UTC" });
  assert.doesNotMatch(html({ label: "grep -rn parseFloat src", title: "grep -rn parseFloat src" }), /title=/);
  assert.doesNotMatch(html({ label: "invoice.js" }), /title=/);
  assert.match(html({ label: "grep -rn parseFloat…", title: "grep -rn parseFloat src lib test" }), /<span class="rr-chip k-cmd" title="grep -rn parseFloat src lib test">/);
  // the same goes for the row's own tooltip (its detail): not when a chip already shows exactly that
  const row = (detail: string) => entryHtml({ ...base, status: "done", detail, chips: [{ kind: "cmd", label: "node --test", title: "node --test" }] }, full, { timeZone: "UTC" });
  assert.doesNotMatch(row("node --test"), /title=/);
  assert.match(row("node --test --test-reporter=spec test/*.test.js"), /<div class="rr-line" title="node --test --test-reporter=spec test\/\*\.test\.js">/);
});

test("the live view's motion: a quick light entrance, a fading thumb, a header clear of the fade", async () => {
  const { RECEIPT_CSS } = await import("../extension/lib/styles.ts");
  // rows rise a few px with a light blur and no start delay
  assert.match(RECEIPT_CSS, /\.rr-row\.enter,\.rr-phase\.enter\{animation:rr-enter \.16s ease-out both\}/);
  assert.match(RECEIPT_CSS, /@keyframes rr-enter\{from\{opacity:0;filter:blur\(2px\)\}/);
  assert.match(RECEIPT_CSS, /@keyframes rr-rise\{from\{transform:translateY\(4px\)\}/);
  assert.doesNotMatch(RECEIPT_CSS, /--rr-delay/);
  // the thumb hugs the card edge and is invisible unless the page says the log just moved
  assert.match(RECEIPT_CSS, /\.rr-thumb\{position:absolute;right:1px;width:4px;[^}]*opacity:0;transition:opacity \.25s ease\}/);
  assert.match(RECEIPT_CSS, /\.rr-thumb\.show,\.rr-thumb:hover,\.rr-thumb:active\{opacity:1;/);
  // a failure's dot cross-fades to red and its badge fades in
  assert.match(RECEIPT_CSS, /\.rr-dot\{[^}]*transition:fill \.14s ease\}/);
  assert.match(RECEIPT_CSS, /\.rr-live \.rr-badge\{animation:rr-fade \.14s ease-out both\}/);
  assert.match(RECEIPT_CSS, /\.rr-head\{[^}]*padding:15px 16px 5px\}/);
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
