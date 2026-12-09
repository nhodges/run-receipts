import { test } from "node:test";
import assert from "node:assert/strict";
import { foldReceipt, parseTestSummary } from "../extension/lib/fold.ts";
import { lineDiff } from "../extension/lib/diff.ts";
import { redact } from "../extension/lib/redact.ts";
import { renderTranscript } from "../extension/lib/text.ts";
import { golden, loadDir, stream } from "./helpers.ts";

const UTC = { timeZone: "UTC" };
const call = (callId: string, name: string, input: any, kind = "tool", runId = "run_0") =>
  ["call.requested", { callId, capability: { kind, name }, input, owner: { runId } }, { runId, turnId: "turn_0" }] as [string, any, any];
const settled = (callId: string, output: any, outcome = "completed", extra: any = {}) =>
  ["call.settled", { callId, outcome, output, ...extra }, { turnId: "turn_0" }] as [string, any, any];
const start = (agentName = "builder") =>
  [
    ["session.started", { runtime: { agentName, eveVersion: "1.10.0" } }],
    ["delivery.consumed", { parts: [{ kind: "text", text: "Ship the thing" }], turnId: "turn_0" }],
    ["turn.started", { turnId: "turn_0" }, { turnId: "turn_0" }],
  ] as Array<[string, any, any?]>;
const end = [["turn.settled", { turnId: "turn_0", outcome: "completed" }, { turnId: "turn_0" }]] as Array<[string, any, any?]>;

test("golden: recorded eve run (parent + 2 sub-agent sessions) → receipt JSON and transcript", () => {
  const receipt = foldReceipt(loadDir("coding-run"), { final: true, agentName: "Atlas" });
  golden("coding-run.receipt.json", JSON.stringify(receipt, null, 2) + "\n");
  golden("coding-run.transcript.txt", renderTranscript(receipt, UTC));
});

test("sub-agent usage is counted once in the coding run", () => {
  const { inputTokens, outputTokens } = foldReceipt(loadDir("coding-run")).totals;
  assert.deepEqual([inputTokens, outputTokens], [14_410, 816]);
});

test("sub-agent usage falls back to each unread child's parent rollup", () => {
  const [root, reviewer, docs] = loadDir("coding-run");
  assert.ok(root && reviewer && docs);
  for (const streams of [[root], [root, reviewer], [root, { ...docs, records: [] }]]) {
    const { inputTokens, outputTokens } = foldReceipt(streams).totals;
    assert.deepEqual([inputTokens, outputTokens], [14_410, 816]);
  }
});

test("golden: probe run recorded from eve dev", () => {
  const receipt = foldReceipt(loadDir("probe"), { final: true });
  golden("probe.transcript.txt", renderTranscript(receipt, UTC));
});

test("a tool call's start and result are one entry, updated in place", () => {
  const s = stream("s_root", [...start(), call("c1", "read_file", { path: "src/a.ts" }), ["call.started", { callId: "c1" }], settled("c1", { content: "1: x", truncated: false }), ...end]);
  const running = foldReceipt([{ ...s, records: s.records.slice(0, 5) }]);
  assert.equal(running.entries.length, 1);
  assert.equal(running.entries[0]!.status, "running");
  assert.equal(running.working, true);
  const done = foldReceipt([s]);
  assert.equal(done.entries.length, 1);
  assert.equal(done.entries[0]!.id, running.entries[0]!.id, "stable id across re-folds");
  assert.equal(done.entries[0]!.status, "done");
  assert.equal(done.entries[0]!.action, "read");
  assert.deepEqual(done.entries[0]!.chips.map((c) => c.label), ["a.ts"]);
  assert.equal(done.working, false);
});

test("entries keep event order; replayed lines are deduplicated", () => {
  const s = stream("s_root", [...start(), call("c1", "glob", { pattern: "**/*.ts" }), settled("c1", []), call("c2", "grep", { pattern: "TODO" }), settled("c2", []), ...end]);
  const twice = { sessionId: "s_root", records: [...s.records, ...s.records] };
  const r = foldReceipt([twice]);
  assert.deepEqual(r.entries.map((e) => e.chips[0]!.label), ["**/*.ts", "TODO"]);
  assert.equal(r.totals.events, 2);
  // Typed reader shape (meta.position) is accepted and deduped by position.
  const typed = s.records.flatMap((rec: any, line) => rec.facts.map((f: any, index: number) => ({ ...f, meta: { position: { line, index }, at: rec.at } })));
  const r2 = foldReceipt([{ sessionId: "s_root", records: [...typed, ...typed] }]);
  assert.deepEqual(r2.entries.map((e) => e.id), r.entries.map((e) => e.id));
});

function forkFixture(returned: { a: boolean; b: boolean }, bOutcome = "completed") {
  const root = stream("s_root", [
    ...start(),
    call("ca", "billing", { message: "Audit the money code" }, "agent", "run_1"),
    call("cb", "docs", { message: "Update the docs" }, "agent", "run_1"),
    ["child.opened", { sessionId: "s_a", name: "billing", owner: { callId: "ca" } }],
    ["child.opened", { sessionId: "s_b", name: "docs", owner: { callId: "cb" } }],
    call("c3", "write_file", { path: "src/report.ts", content: "a\nb\nc\n" }, "tool", "run_2"),
    settled("c3", { existed: false }),
    ...(returned.a ? [settled("ca", "audit done")] : []),
    ...(returned.b ? [settled("cb", bOutcome === "completed" ? "docs updated" : undefined, bOutcome)] : []),
    ...end,
  ]);
  const a = stream("s_a", [["session.started", { parent: { sessionId: "s_root", callId: "ca" }, runtime: { agentName: "billing" } }], call("a1", "edit_file", { path: "money.ts", edits: [{ oldText: "x\n", newText: "y\nz\n" }] }), settled("a1", { replacements: 1 })], Date.parse("2026-12-08T09:12:05Z"));
  const b = stream("s_b", [["session.started", { parent: { sessionId: "s_root", callId: "cb" }, runtime: { agentName: "docs" } }], call("b1", "read_file", { path: "README.md" }), settled("b1", { content: "", truncated: false })], Date.parse("2026-12-08T09:12:06Z"));
  return [root, a, b];
}

test("parallel sub-agent calls fork from one row and merge back where their results return", () => {
  const r = foldReceipt(forkFixture({ a: true, b: true }));
  const kinds = r.entries.map((e) => `${e.kind}:${e.lane}`);
  const fork = r.entries.find((e) => e.kind === "fork")!;
  assert.deepEqual(fork.forks, ["s_a", "s_b"]);
  assert.equal(fork.action, "split the work between");
  assert.deepEqual(fork.chips.map((c) => c.label), ["Billing", "Docs"]);
  // results that come back together share one merge row, like the hand-off shares one fork row
  const merges = r.entries.filter((e) => e.kind === "merge");
  assert.deepEqual(merges.map((m) => m.merges), [["s_a", "s_b"]]);
  assert.equal(merges[0]!.action, "got the results from");
  assert.deepEqual(merges[0]!.chips.map((c) => c.label), ["Billing", "Docs"]);
  assert.equal(merges[0]!.quote, "audit done\ndocs updated");
  assert.ok(r.lanes.every((l) => l.mergeEntry === merges[0]!.id));
  // fork comes first, each lane's rows sit between the fork and the merge
  const idx = (pred: (e: any) => boolean) => r.entries.findIndex(pred);
  assert.ok(idx((e) => e.kind === "fork") < idx((e) => e.lane === "s_a"));
  assert.ok(idx((e) => e.lane === "s_a") < idx((e) => e.kind === "merge"));
  assert.ok(idx((e) => e.lane === "s_b") < idx((e) => e.kind === "merge"));
  assert.ok(r.lanes.every((l) => l.returned));
  assert.equal(kinds.filter((k) => k.startsWith("open")).length, 0);
  assert.equal(r.agents.map((a) => a.name).join(","), "Builder,Billing,Docs");
});

test("results that return at different points keep their own merge rows", () => {
  const [root, a, b] = forkFixture({ a: true, b: true });
  // a step of the parent's own lands between the two returns
  const recs = root!.records as any[];
  const cb = recs.findIndex((x) => x.facts[0].type === "call.settled" && x.facts[0].data.callId === "cb");
  const between = [call("c4", "read_file", { path: "notes.md" }, "tool", "run_3"), settled("c4", { content: "", truncated: false })];
  const facts = [...recs.slice(0, cb), ...between.map(([type, data, scope]) => ({ facts: [{ type, data, scope: scope ?? null }] })), ...recs.slice(cb)];
  const start0 = Date.parse("2026-12-08T09:12:00Z");
  const r = foldReceipt([{ sessionId: "s_root", records: facts.map((x, i) => ({ ...x, at: new Date(start0 + i * 1000).toISOString() })) }, a!, b!]);
  const merges = r.entries.filter((e) => e.kind === "merge");
  assert.deepEqual(merges.map((m) => m.merges), [["s_a"], ["s_b"]]);
  assert.deepEqual(merges.map((m) => m.action), ["got the result from", "got the result from"]);
});

test("timeScale stretches elapsed time from the first event and leaves order alone", () => {
  const plain = foldReceipt(forkFixture({ a: true, b: true }));
  const slow = foldReceipt(forkFixture({ a: true, b: true }), { timeScale: 60 });
  assert.deepEqual(slow.entries.map((e) => e.id), plain.entries.map((e) => e.id));
  assert.equal(slow.startedAt, plain.startedAt);
  assert.equal(slow.totals.durationMs, plain.totals.durationMs * 60);
  const gap = (r: typeof plain) => Date.parse(r.entries[1]!.at) - Date.parse(r.entries[0]!.at);
  assert.equal(gap(slow), gap(plain) * 60);
});

test("a sub-agent whose result never comes back stays open: 'No return recorded'", () => {
  const r = foldReceipt(forkFixture({ a: true, b: false }), { final: true });
  const lane = r.lanes.find((l) => l.id === "s_b")!;
  assert.equal(lane.returned, false);
  assert.equal(lane.mergeEntry, undefined);
  const open = r.entries.filter((e) => e.kind === "open");
  assert.equal(open.length, 1);
  assert.equal(open[0]!.lane, "s_b");
  assert.equal(open[0]!.action, "No return recorded");
  assert.equal(r.entries[r.entries.length - 1]!.kind, "open");
  // while still running, the lane is simply open (no marker yet)
  const live = foldReceipt(forkFixture({ a: true, b: false }).map((s, i) => (i === 0 ? { ...s, records: s.records.slice(0, -1) } : s)));
  assert.equal(live.working, true);
  assert.equal(live.entries.filter((e) => e.kind === "open").length, 0);
});

test("failed vs warning: test failures and tool errors are red, a non-test non-zero exit is a warning", () => {
  const r = foldReceipt([
    stream("s_root", [
      ...start(),
      call("t1", "bash", { command: "pnpm test" }),
      settled("t1", { exitCode: 1, stdout: "Tests:       4 failed, 8 passed, 12 total", stderr: "" }),
      call("g1", "bash", { command: "grep -rn TODO src" }),
      settled("g1", { exitCode: 1, stdout: "", stderr: "" }),
      call("x1", "web_fetch", { url: "https://example.com/doc" }),
      settled("x1", undefined, "failed", { error: { message: "fetch failed: ECONNREFUSED" } }),
      call("d1", "deploy", {}),
      settled("d1", undefined, "denied"),
      call("t2", "bash", { command: "node --test" }),
      settled("t2", { exitCode: 0, stdout: "ℹ tests 12\nℹ pass 12\nℹ fail 0", stderr: "" }),
      ...end,
    ]),
  ]);
  const [t1, g1, x1, d1, t2] = r.entries;
  assert.deepEqual([t1!.kind, t1!.status, t1!.badge], ["test", "failed", { text: "4 of 12 failed", tone: "fail" }]);
  assert.deepEqual([g1!.kind, g1!.status, g1!.badge], ["tool", "warning", { text: "exit 1", tone: "warn" }]);
  assert.deepEqual([x1!.status, x1!.badge?.tone, x1!.detail], ["failed", "fail", "fetch failed: ECONNREFUSED"]);
  assert.deepEqual([d1!.status, d1!.badge], ["warning", { text: "denied", tone: "warn" }]);
  assert.deepEqual([t2!.status, t2!.badge], ["done", { text: "12 passed", tone: "ok" }]);
  assert.equal(r.totals.failed, 2);
  assert.equal(r.totals.warnings, 2);
  assert.deepEqual(r.entries.map((e) => e.phase), ["Test", "Test", "Test", "Test", "Test"]);
});

test("diff counts appear only when the change is attributable", () => {
  const r = foldReceipt([
    stream("s_root", [
      ...start(),
      // unknown pre-image: no counts
      call("w0", "write_file", { path: "a.ts", content: "1\n2\n" }),
      settled("w0", { existed: true }),
      // new file: all lines added
      call("w1", "write_file", { path: "b.ts", content: "1\n2\n3\n" }),
      settled("w1", { existed: false }),
      // full read gives a pre-image, so a rewrite is attributable
      call("r1", "read_file", { path: "c.ts" }),
      settled("r1", { content: "1: keep\n2: old\n3: keep", truncated: false, totalLines: 3 }),
      call("w2", "write_file", { path: "c.ts", content: "keep\nnew\nnewer\nkeep\n" }),
      settled("w2", { existed: true }),
      // a truncated read is not a pre-image
      call("r2", "read_file", { path: "d.ts" }),
      settled("r2", { content: "1: a", truncated: true }),
      call("w3", "write_file", { path: "d.ts", content: "b\n" }),
      settled("w3", { existed: true }),
      // edit_file carries its own before/after text
      call("e1", "edit_file", { path: "e.ts", edits: [{ oldText: "a\nb", newText: "a\nc\nd" }, { oldText: "z", newText: "" }] }),
      settled("e1", { path: "e.ts", replacements: 2 }),
      // shell commands never get counts
      call("s1", "bash", { command: "sed -i s/a/b/ f.ts" }),
      settled("s1", { exitCode: 0, stdout: "" }),
      ...end,
    ]),
  ]);
  const byChip = (label: string) => r.entries.find((e) => e.chips[0]?.label === label && e.kind === "edit")!;
  assert.equal(byChip("a.ts").diff, undefined);
  assert.deepEqual(byChip("b.ts").diff, { added: 3, removed: 0 });
  assert.equal(byChip("b.ts").action, "created");
  assert.deepEqual(byChip("c.ts").diff, { added: 2, removed: 1 });
  assert.equal(byChip("d.ts").diff, undefined);
  assert.deepEqual(byChip("e.ts").diff, { added: 2, removed: 2 });
  assert.equal(r.entries.find((e) => e.kind === "tool")!.diff, undefined);
  assert.deepEqual([r.totals.added, r.totals.removed], [7, 3]);
});

test("phases are Plan → Build → Test and never step back, unless the agent marks one", () => {
  const r = foldReceipt([
    stream("s_root", [
      ...start(),
      call("r", "read_file", { path: "a" }), settled("r", {}),
      call("w", "write_file", { path: "a", content: "x" }), settled("w", { existed: false }),
      call("t", "bash", { command: "npx vitest run" }), settled("t", { exitCode: 0, stdout: "Tests  3 passed (3)" }),
      call("f", "edit_file", { path: "a", edits: [{ oldText: "x", newText: "y" }] }), settled("f", { replacements: 1 }),
      call("p", "receipts__phase", { phase: "Review" }), settled("p", { runReceipts: "phase", phase: "Review" }),
      call("n", "receipts__note", { text: "Ping @dana before release" }), settled("n", { runReceipts: "note", text: "Ping @dana before release" }),
      ...end,
    ]),
  ]);
  assert.deepEqual(r.entries.map((e) => `${e.phase}:${e.kind}`), ["Plan:read", "Build:edit", "Test:test", "Test:edit", "Review:note"]);
  assert.equal(r.entries.at(-1)!.quote, "Ping @dana before release");
  // an app tool that happens to be called "note" is not mistaken for ours
  const other = foldReceipt([stream("s_root", [...start(), call("n", "crm__note", { text: "hi" }), settled("n", { ok: true }), ...end])]);
  assert.equal(other.entries[0]!.kind, "tool");
});

test("narration becomes a quote on the next row; the final reply is a 'wrapped up' row", () => {
  const r = foldReceipt([
    stream("s_root", [
      ...start(),
      ["content.completed", { kind: "text", phase: "narration", runId: "run_0", value: "Looking at the brief first." }, { runId: "run_0" }],
      call("r", "read_file", { path: "brief.md" }), settled("r", {}),
      ["content.completed", { kind: "text", phase: "reply", runId: "run_1", value: "Done." }, { runId: "run_1", turnId: "turn_0" }],
      ...end,
    ]),
  ]);
  assert.equal(r.entries[0]!.quote, "Looking at the brief first.");
  assert.equal(r.entries[1]!.kind, "done");
  assert.equal(r.entries[1]!.quote, "Done.");
});

test("PR links in tool output become PR chips", () => {
  const r = foldReceipt([stream("s_root", [...start(), call("p", "open_pr", { title: "x" }), settled("p", { url: "https://github.com/acme/shop/pull/57" }), ...end])]);
  assert.deepEqual(r.entries[0]!.chips, [{ kind: "pr", label: "PR #57", href: "https://github.com/acme/shop/pull/57", title: "acme/shop#57" }]);
  assert.equal(r.entries[0]!.action, "opened");
});

test("a stubbed PR says so, and a tool that only mentions a PR 'linked' it", () => {
  const stub = foldReceipt([stream("s_root", [...start(), call("p", "open_pr", { title: "x" }), settled("p", { url: "https://github.com/acme/shop/pull/57", stub: true }), ...end])]);
  assert.equal(stub.entries[0]!.chips[0]!.label, "PR #57 (stub)");
  const linked = foldReceipt([stream("s_root", [...start(), call("s", "search_issues", { q: "x" }), settled("s", { text: "see https://github.com/acme/shop/pull/57" }), ...end])]);
  assert.equal(linked.entries[0]!.action, "linked");
});

test("only a tool that opens PRs 'opened' one; get/list tools linked it", () => {
  const url = { url: "https://github.com/acme/shop/pull/57" };
  for (const [name, want] of [["create_pull_request", "opened"], ["open_pr", "opened"], ["get_pr", "linked"], ["list_prs", "linked"], ["comment_pr", "linked"]]) {
    const r = foldReceipt([stream("s_root", [...start(), call("p", name!, {}), settled("p", url), ...end])]);
    assert.equal(r.entries[0]!.action, want, name);
  }
});

test("a failed or denied edit does not count as a changed file; input.file is a path too", () => {
  const r = foldReceipt([
    stream("s_root", [
      ...start(),
      call("w0", "write_file", { path: "ok.ts", content: "1\n" }),
      settled("w0", { existed: false }),
      call("w1", "write_file", { path: "denied.ts", content: "1\n" }),
      settled("w1", undefined, "denied"),
      call("w2", "edit_file", { path: "broken.ts", edits: [] }),
      settled("w2", undefined, "failed", { error: { message: "no match" } }),
      call("w3", "write_file", { file: "alt.ts", content: "1\n2\n" }),
      settled("w3", { existed: false }),
      ...end,
    ]),
  ]);
  assert.deepEqual(r.totals.filesChanged, ["alt.ts", "ok.ts"]);
  // A failed or denied edit is neither "changed" nor "only read".
  assert.deepEqual(r.totals.files, ["alt.ts", "ok.ts"]);
  assert.equal(r.entries.find((e) => e.chips[0]?.label === "alt.ts")!.diff?.added, 2);
});

test("failed turns are recorded as errors", () => {
  const r = foldReceipt([stream("s_root", [...start(), ["turn.settled", { turnId: "turn_0", outcome: "failed", error: { message: "MODEL_CALL_FAILED" } }, { turnId: "turn_0" }]])]);
  assert.deepEqual([r.entries[0]!.kind, r.entries[0]!.status, r.entries[0]!.detail], ["error", "failed", "MODEL_CALL_FAILED"]);
});

test("test summaries: only stated counts", () => {
  assert.deepEqual(parseTestSummary("4 of 12 failed"), { failed: 4, total: 12 });
  assert.deepEqual(parseTestSummary("# tests 9\n# pass 7\n# fail 2"), { failed: 2, passed: 7, total: 9 });
  assert.deepEqual(parseTestSummary("ℹ tests 9\nℹ pass 7\nℹ fail 2"), { failed: 2, passed: 7, total: 9 });
  assert.deepEqual(parseTestSummary("Tests:       4 failed, 8 passed, 12 total"), { failed: 4, passed: 8, total: 12 });
  assert.deepEqual(parseTestSummary("== 3 failed, 5 passed in 0.12s =="), { failed: 3, passed: 5, total: 8 });
  assert.equal(parseTestSummary("compiled ok"), undefined);
});

test("a test run is green only with a stated passed count", () => {
  const run = (stdout: string, exitCode = 0) =>
    foldReceipt([stream("s_root", [...start(), call("t", "bash", { command: "npx jest" }), settled("t", { exitCode, stdout }), ...end])]).entries[0]!;
  assert.equal(run("Tests:       3 skipped, 3 total").badge, undefined);
  assert.deepEqual(run("Tests:       3 passed, 3 total").badge, { text: "3 passed", tone: "ok" });
});

test("once the root turn settles, a sub-agent that never answered shows 'No return recorded' without final:true", () => {
  const r = foldReceipt(forkFixture({ a: true, b: false }));
  assert.equal(r.working, false);
  assert.equal(r.entries.filter((e) => e.kind === "open").length, 1);
});

test("lineDiff counts changed lines", () => {
  assert.deepEqual(lineDiff("a\nb\nc\n", "a\nB\nc\nd\n"), { added: 2, removed: 1 });
  assert.deepEqual(lineDiff("", "x\n"), { added: 1, removed: 0 });
  assert.deepEqual(lineDiff("same\n", "same\n"), { added: 0, removed: 0 });
  const many = (p: string) => Array.from({ length: 2500 }, (_, i) => `${p}${i}`).join("\n");
  assert.equal(lineDiff(many("a"), many("b")), undefined);
});

test("secrets in commands and quotes are redacted", () => {
  // Fake credentials, assembled at runtime so secret scanners don't flag the test itself.
  const fake = ["sk", "proj", "abcdefghijklmnopqrstuvwx"].join("-");
  const bearer = ["abcdefgh", "ijklmnop", "1234"].join("");
  const r = foldReceipt([
    stream("s_root", [...start(), call("b", "bash", { command: ["curl -H \"Authorization: Bearer ", bearer, "\" -d key=", fake].join("") }), settled("b", { exitCode: 0 }), ...end]),
  ]);
  const shown = JSON.stringify(r.entries);
  assert.ok(!shown.includes(bearer));
  assert.ok(!shown.includes(fake));
  assert.ok(redact("password=hunter2").includes("[redacted]"));
});

test("a cancelled sub-agent is a warning, a failed one is red; both close their lane", () => {
  const cancelled = foldReceipt(forkFixture({ a: true, b: true }, "cancelled"), { final: true });
  const m = cancelled.entries.find((e) => e.kind === "merge" && e.chips[0]?.label === "Docs")!;
  assert.equal(m.action, "got no result from");
  assert.equal(m.status, "warning");
  assert.equal(m.badge?.tone, "warn");
  assert.equal(cancelled.lanes.find((l) => l.id === "s_b")!.returned, true);
  const failed = foldReceipt(forkFixture({ a: true, b: true }, "failed"), { final: true });
  assert.equal(failed.entries.find((e) => e.kind === "merge" && e.chips[0]?.label === "Docs")!.status, "failed");
});

test("a phase the agent names sticks until it names another", () => {
  const r = foldReceipt([
    stream("s_root", [
      ...start(),
      call("p", "receipts__phase", { phase: "Review" }), settled("p", { runReceipts: "phase", phase: "Review" }),
      call("r", "read_file", { path: "a" }), settled("r", {}),
      call("w", "write_file", { path: "a", content: "x" }), settled("w", { existed: false }),
      call("t", "bash", { command: "npm test" }), settled("t", { exitCode: 0, stdout: "# pass 3" }),
      call("p2", "receipts__phase", { phase: "Ship" }), settled("p2", { runReceipts: "phase", phase: "Ship" }),
      call("r2", "read_file", { path: "b" }), settled("r2", {}),
      ...end,
    ]),
  ]);
  assert.deepEqual(r.entries.map((e) => `${e.phase}:${e.kind}`), ["Review:read", "Review:edit", "Review:test", "Ship:read"]);
});

test("a shell command forgets file pre-images, and oversized diffs show no count", () => {
  const big = Array.from({ length: 2500 }, (_, i) => `line ${i}`).join("\n") + "\n";
  const bigAfter = Array.from({ length: 2500 }, (_, i) => `changed ${i}`).join("\n") + "\n";
  const numbered = (t: string) => t.split("\n").slice(0, -1).map((l, i) => `${i + 1}: ${l}`).join("\n");
  const r = foldReceipt([
    stream("s_root", [
      ...start(),
      call("r", "read_file", { path: "a.ts" }), settled("r", { content: "1: one\n2: two", truncated: false }),
      call("sh", "bash", { command: "sed -i s/one/uno/ a.ts" }), settled("sh", { exitCode: 0 }),
      call("w", "write_file", { path: "a.ts", content: "uno\ntwo\nthree\n" }), settled("w", { existed: true }),
      call("e", "edit_file", { path: "big.ts", edits: [{ oldText: big, newText: bigAfter }] }), settled("e", { replacements: 1 }),
      ...end,
    ]),
  ]);
  const edits = r.entries.filter((e) => e.kind === "edit");
  assert.equal(edits[0]!.diff, undefined, "pre-image may be stale after a shell command");
  assert.equal(edits[1]!.diff, undefined, "too large to diff exactly");
  void numbered;
});

test("failing test names are kept (redacted) for the row's details", () => {
  const out = "▶ totals\n  ✔ adds lines (1ms)\n  ✖ rounds to cents (2.1ms)\nnot ok 3 - inclusive tax\n# fail 2\n# pass 1\n# tests 3";
  const r = foldReceipt([stream("s_root", [...start(), call("t", "bash", { command: "node --test" }), settled("t", { exitCode: 1, stdout: out }), ...end])]);
  const t = r.entries[0]!;
  assert.equal(t.status, "failed");
  assert.equal(t.badge?.text, "2 of 3 failed");
  assert.equal(t.detail, "✖ rounds to cents\nnot ok 3 - inclusive tax");
});

test("file names and phase labels are redacted too", () => {
  const fake = ["ghp", "abcdefghijklmnopqrstuvwxyz0123456789"].join("_");
  const r = foldReceipt([
    stream("s_root", [
      ...start(),
      call("p", "receipts__phase", { phase: `Deploy ${fake}` }), settled("p", { runReceipts: "phase", phase: `Deploy ${fake}` }),
      call("r", "read_file", { path: `keys/${fake}.txt` }), settled("r", {}),
      ...end,
    ]),
  ]);
  const shown = JSON.stringify(r);
  assert.ok(!shown.includes(fake), shown);
});
