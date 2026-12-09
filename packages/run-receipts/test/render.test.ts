import { test } from "node:test";
import assert from "node:assert/strict";
import { foldReceipt } from "../extension/lib/fold.ts";
import { renderReceiptHtml } from "../extension/lib/html.ts";
import { footHtml, renderParts, updateWrappedResults } from "../extension/lib/render.ts";
import { renderLiveHtml } from "../extension/lib/live.ts";
import { renderTranscript } from "../extension/lib/text.ts";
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
  assert.doesNotMatch(html, /connect-src/);
  // PR links are navigation anchors.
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
  assert.equal((html.match(/class="rr-row k-merge s-done"/g) ?? []).length, 1);
  assert.match(html, /<blockquote class="rr-note"><span class="rr-note-label">/);
  assert.match(html, /<span class="rr-sr">Edit: <\/span>/);
  assert.match(html, /<time datetime="2026-12-08T16:53:49/);
  assert.match(html, /<h2>Ship<\/h2>/);
});

test("failure ink accompanies a result word and a closed disclosure", () => {
  const html = renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true }), { timeZone: "UTC" });
  assert.match(html, /<strong class="rr-result fail">2\/9 FAIL<\/strong><\/span><\/div><details class="rr-more"><summary>failure details<\/summary><pre><span class="rr-detail-bullet">✖ tax-inclusive/);
  assert.doesNotMatch(html, /<details class="rr-more" open/);
  assert.match(html, /\.s-failed \.rr-code\{color:var\(--paper\);background:var\(--red\)/);
});

test("test commands stay grouped and results can wrap independently", async () => {
  const { RECEIPT_CSS } = await import("../extension/lib/styles.ts");
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const { rows } = renderParts(full);
  const failed = rows.find((row) => row.cls.includes("k-test s-failed"))!;
  assert.match(failed.main, /<span class="rr-command"><span class="rr-token">\$&nbsp;node --test<span class="rr-caret" aria-hidden="true"><\/span><\/span><\/span>/);
  assert.match(failed.main, /<\/span><span class="rr-amount">.*<strong class="rr-result fail">2\/9 FAIL/);
  assert.match(RECEIPT_CSS, /\.rr-line\{[^}]*display:flex;flex-wrap:wrap;[^}]*row-gap:4px/);
  assert.match(RECEIPT_CSS, /\.rr-line:has\(>\.rr-diff\)\{flex-wrap:nowrap\}/);
  assert.match(RECEIPT_CSS, /\.rr-amount\{[^}]*flex:1 0 auto;[^}]*justify-content:flex-end/);
  assert.doesNotMatch(RECEIPT_CSS, /\.result-wrapped[^{}]*\.rr-amount\{[^}]*justify-content:flex-start/);
  assert.match(RECEIPT_CSS, /@container \(min-width:16px\)\{\s*\.rr-amount \.rr-leader::after/);
});

test("only second-line results switch to the wrapped layout", () => {
  const wrapped: boolean[] = [];
  const item = { getBoundingClientRect: () => ({ bottom: 18 }) };
  const line = { classList: { toggle: (name: string, value: boolean) => {
    assert.equal(name, "result-wrapped");
    wrapped.push(value);
  } } };
  const amounts = [0, 22].map((top) => ({
    parentElement: line, previousElementSibling: item, getBoundingClientRect: () => ({ top }),
  }));
  const list = { querySelectorAll: () => amounts } as unknown as Element;
  updateWrappedResults(list);
  assert.deepEqual(wrapped, [false, true]);
});

test("offline status is part of the opening metadata", () => {
  const html = renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true }));
  assert.match(html, /<div class="rr-meta">[^<]*Completed<\/div>/);
  assert.doesNotMatch(html, /class="rr-run"/);
});

test("agent codes match their lane pattern and resolve collisions", () => {
  const full = foldReceipt(loadDir("coding-run"), { final: true, agentName: "Atlas" });
  const html = renderReceiptHtml(full);
  assert.match(html, /rr-code primary" title="Atlas" aria-hidden="true">AT/);
  assert.match(html, /rr-code solid" title="Reviewer" aria-hidden="true">RV/);
  assert.match(html, /rr-code dashed" title="Docs" aria-hidden="true">DC/);
  full.agents[1]!.name = "Atlas";
  assert.match(renderReceiptHtml(full), /rr-code solid" title="Atlas" aria-hidden="true">A1/);
});

test("fork and merge use the same patterned brackets through interleaved rows", () => {
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const { rows, gutterWidth } = renderParts(full);
  assert.equal(gutterWidth, 48);
  const fork = rows.findIndex((r) => r.cls.includes("k-fork"));
  const merge = rows.findIndex((r) => r.cls.includes("k-merge"));
  for (const stroke of ["solid", "dashed"]) {
    assert.ok(rows[fork]!.gutter.includes(`${stroke} start`));
    assert.ok(rows[merge]!.gutter.includes(`${stroke} end`));
    const between = rows.slice(fork + 1, merge);
    assert.ok(between.every((row) => row.gutter.includes(stroke)));
    assert.ok(between.some((row) => row.gutter.includes(`${stroke} node`)));
    assert.ok(rows.slice(merge + 1).every((row) => !row.gutter.includes(stroke)));
  }
  const early = renderParts({ ...full, working: true, entries: full.entries.slice(0, 3) });
  assert.equal(early.gutterWidth, gutterWidth);
});

test("a fork has boxed agent codes before the child lanes arrive", () => {
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const fork = full.entries.find((e) => e.kind === "fork")!;
  const entries = full.entries.slice(0, full.entries.indexOf(fork) + 1);
  const { rows } = renderParts({ ...full, working: true, entries });
  const row = rows.find((r) => r.entry === fork.id)!;
  assert.match(row.gutter, /solid start tip/);
  assert.match(row.gutter, /dashed start tip/);
  const pending = renderParts({ ...full, working: true, agents: full.agents.slice(0, 1), lanes: [], entries: [
    ...entries.slice(0, -1), { ...fork, chips: fork.chips.map((chip) => ({ ...chip, agent: undefined })) },
  ] }).rows.find((r) => r.entry === fork.id)!;
  assert.match(pending.main, /<span class="rr-agent-list"><span class="rr-code solid"[^>]*>RV<.* <span class="rr-agent-tail">and <span class="rr-code dashed"[^>]*>DC</);
  assert.equal(pending.gutter, row.gutter);

  const firstChild = full.entries.find((entry) => entry.lane !== "main")!;
  const beforeChild = full.entries.slice(0, full.entries.indexOf(firstChild));
  const rowsAt = (entries: typeof beforeChild) => renderParts({ ...full, working: true, entries }).rows;
  assert.ok(rowsAt(beforeChild).slice(rows.findIndex((r) => r.entry === fork.id) + 1).every((r) => !r.gutter.includes("rr-bracket")));
  assert.match(rowsAt([...beforeChild, firstChild]).at(-1)!.gutter, /node tip/);
});

test("third and fourth concurrent lanes use dotted and double strokes", () => {
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  for (const i of [3, 4]) {
    const id = `extra-${i}`;
    full.agents.push({ id, name: id, color: i });
    full.lanes.push({ ...full.lanes[0]!, id, agent: id });
  }
  const { rows } = renderParts(full);
  const fork = rows.find((r) => r.cls.includes("k-fork"))!;
  assert.match(fork.gutter, /dotted start/);
  assert.match(fork.gutter, /double start/);
});

test("every row shows its time at minute resolution", () => {
  const receipt = foldReceipt(loadDir("coding-run"), { final: true });
  const html = renderReceiptHtml(receipt, { timeZone: "UTC" });
  const times = [...html.matchAll(/<time datetime="[^"]+"([^>]*)>([^<]*)<\/time>/g)];
  assert.equal(times.length, receipt.entries.length);
  for (const [, attrs, text] of times) {
    assert.equal(attrs, "", "no hidden repeats");
    assert.match(text!, /^\d\d:\d\d$/);
  }
  assert.doesNotMatch(html, /time\.same/);
});

test("an item has a tooltip only when it says more than its label", async () => {
  const { entryHtml } = await import("../extension/lib/render.ts");
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const base = full.entries.find((e) => e.chips.length)!;
  const html = (chip: { label: string; title?: string }) => entryHtml({ ...base, detail: undefined, chips: [{ kind: "cmd", ...chip }] }, full, { timeZone: "UTC" });
  assert.doesNotMatch(html({ label: "grep -rn parseFloat src", title: "grep -rn parseFloat src" }), /<b title=|rr-line" title=/);
  assert.doesNotMatch(html({ label: "invoice.js" }), /<b title=|rr-line" title=/);
  assert.match(html({ label: "grep -rn parseFloat src" }), /<span class="rr-token">\$&nbsp;grep<\/span> -rn parseFloat <span class="rr-token">src<span class="rr-caret"/);
  assert.match(html({ label: "grep -rn parseFloat…", title: "grep -rn parseFloat src lib test" }), /<b title="grep -rn parseFloat src lib test">/);
  // the same goes for the row's own tooltip (its detail): not when a chip already shows exactly that
  const row = (detail: string) => entryHtml({ ...base, status: "done", detail, chips: [{ kind: "cmd", label: "node --test", title: "node --test" }] }, full, { timeZone: "UTC" });
  assert.doesNotMatch(row("node --test"), /<b title=|rr-line" title=/);
  assert.match(row("node --test --test-reporter=spec test/*.test.js"), /<div class="rr-line" title="node --test --test-reporter=spec test\/\*\.test\.js">/);
});

test("line arrival highlights the full row and respects reduced motion", async () => {
  const { RECEIPT_CSS } = await import("../extension/lib/styles.ts");
  assert.match(RECEIPT_CSS, /\.rr-row\.enter,\.rr-printing \.rr-row:last-child\{margin-inline:-8px;padding-inline:8px;background:/);
  assert.match(RECEIPT_CSS, /prefers-reduced-motion:no-preference\)\{\s*\.rr-row\.enter\{animation:tt-print/);
  assert.match(RECEIPT_CSS, /prefers-color-scheme:dark/);
  assert.doesNotMatch(RECEIPT_CSS, /blur\(|rr-halo|rr-thumb/);
});

test("finished receipts receive a deterministic stamp and barcode", () => {
  const full = foldReceipt(loadDir("coding-run"), { final: true });
  const finished = renderReceiptHtml(full);
  assert.match(finished, /class="rr rr-finished"/);
  assert.match(finished, /class="rr-stamp">Completed<small>9\/9 PASSED<\/small>/);
  const barcode = (html: string) => html.match(/<div class="rr-barcode".*?<\/div>/)?.[0];
  assert.ok(barcode(finished));
  assert.equal(barcode(renderReceiptHtml(full)), barcode(finished));
  assert.notEqual(barcode(renderReceiptHtml({ ...full, sessionId: "session_another" })), barcode(finished));
  const failed = renderReceiptHtml({ ...full, outcome: "failed" });
  assert.match(failed, /class="rr-stamp fail">FAILED/);
  for (const html of [renderReceiptHtml({ ...full, working: true }), renderLiveHtml({ sessionId: full.sessionId })]) {
    assert.doesNotMatch(html.split("<script")[0]!, /class="rr-stamp|class="rr-barcode|class="rr rr-finished/);
  }
});

test("totals attribute redacted models and step counts to their agent", () => {
  const full = foldReceipt([
    stream("s_root", [
      ["session.started", { runtime: { agentName: "Atlas" } }],
      ["model.started", { modelId: "vendor/atlas-model" }],
      ["model.started", { modelId: "vendor/atlas-model" }],
    ]),
  ], { final: true });
  const html = renderReceiptHtml(full);
  assert.match(html, /<th scope="col">Agent<\/th><th scope="col">Model<\/th><th scope="col">Steps<\/th>/);
  assert.match(html, /<th scope="row">Atlas<\/th><td>vendor\/<wbr>atlas-<wbr>model<\/td><td>0<\/td>/);
  delete full.agents[0]!.models;
  assert.match(renderReceiptHtml(full), /Unassigned models · vendor\/atlas-model/);
  const recorded = foldReceipt(loadDir("coding-run"), { final: true, agentName: "Atlas" });
  for (const agent of recorded.agents) {
    const steps = recorded.entries.filter((e) => e.agent === agent.id && e.kind !== "open").length;
    assert.match(renderReceiptHtml(recorded), new RegExp(`<th scope="row">${agent.name}</th><td>.*?</td><td>${steps}</td>`));
  }
});

test("golden: rendered receipt HTML for the recorded run", () => {
  golden("coding-run.receipt.html", renderReceiptHtml(foldReceipt(loadDir("coding-run"), { final: true, agentName: "Atlas" }), { timeZone: "UTC" }));
});

test("live page keeps the printer outside the scrolling tape", () => {
  const html = renderLiveHtml({ sessionId: "session_abc123", timeZone: "UTC", maxHeight: 482 });
  const tape = html.slice(html.indexOf('<section class="rr-tape"'), html.indexOf("</section>"));
  assert.match(tape, /rr-head-slot[\s\S]*rr-body|rr-body[\s\S]*rr-head-slot/);
  assert.match(tape, /rr-foot-slot/);
  assert.match(tape, /class="rr-end-slack" aria-hidden="true"/);
  assert.doesNotMatch(tape, /rr-printer|rr-tools/);
  assert.match(html, /<div class="rr-printer">/);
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
  assert.match(html, /Completed<span class="rr-sum-details"><span>tests: 9 passed<\/span> <span>1 failed step along the way<\/span>/);
});

test("token access: an empty ?token= does not shadow a valid Bearer header", () => {
  const req = (url: string, headers: Record<string, string> = {}) => new Request(url, { headers });
  const cfg = { access: "token" as const, token: "s3cret-test-value-123" };
  assert.equal(checkAccess(req("http://x.test/r?token=", { authorization: "Bearer s3cret-test-value-123" }), cfg), undefined);
  assert.equal(checkAccess(req("http://x.test/r?token=wrong"), cfg)?.status, 404);
});

test("file and line totals say they come from file tools, not a workspace diff", () => {
  const receipt = foldReceipt([
    stream("s_root", [
      ["call.requested", { callId: "sh", capability: { kind: "tool", name: "bash" }, input: { command: "echo hi > shell.txt" }, owner: { runId: "r" } }],
      ["call.settled", { callId: "sh", outcome: "completed", output: { exitCode: 0, stdout: "" } }],
      ["turn.settled", { turnId: "turn_0", outcome: "completed" }],
    ]),
  ], { final: true });
  // The shell write is not attributable, so the total is 0 and the label says where the number comes from.
  assert.match(renderReceiptHtml(receipt, { timeZone: "UTC" }), /<dt>Files changed \(via file tools\)<\/dt><span[^>]*><\/span><dd>0<\/dd>/);
  assert.match(renderTranscript(receipt, { timeZone: "UTC" }), /^Changed       none \(via file tools\)$/m);

  const recorded = foldReceipt(loadDir("coding-run"), { final: true });
  assert.match(renderReceiptHtml(recorded, { timeZone: "UTC" }), /<dt>Lines \(via file tools\)<\/dt>/);
  // The live view prints this same footer once the run is done.
  assert.match(footHtml(recorded, { timeZone: "UTC" }, false), /<dt>Files changed \(via file tools\)<\/dt>/);
  assert.match(renderTranscript(recorded, { timeZone: "UTC" }), /^Lines         \+23 -6 \(via file tools\)$/m);
});
