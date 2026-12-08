import { test } from "node:test";
import assert from "node:assert/strict";
import { liveReceipts } from "../extension/lib/live-feed.ts";
import { isSubSession } from "../extension/lib/collect.ts";
import { stream } from "./helpers.ts";

const SECRET = ["hunter", "2-live-feed"].join("");
const RAW = "RAW-STDOUT-THAT-MUST-NOT-LEAVE-THE-SERVER";

function sessions() {
  const root = stream("session_root01", [
    ["session.started", { runtime: { agentName: "atlas" } }],
    ["delivery.consumed", { parts: [{ kind: "text", text: "Fix the totals" }] }],
    ["turn.started", { turnId: "t" }],
    ["call.requested", { callId: "c1", capability: { kind: "tool", name: "bash" }, input: { command: `API_TOKEN=${SECRET} ./check` }, owner: { runId: "r1" } }],
    ["call.settled", { callId: "c1", outcome: "completed", output: { exitCode: 0, stdout: `${RAW} ${SECRET}` } }],
    ["call.requested", { callId: "a1", capability: { kind: "agent", name: "reviewer" }, input: { message: "audit" }, owner: { runId: "r2" } }],
    ["child.opened", { sessionId: "session_child1", name: "reviewer", owner: { callId: "a1" } }],
    ["child.opened", { sessionId: "../../etc/passwd", name: "evil", owner: { callId: "a1" } }],
    ["call.settled", { callId: "a1", outcome: "completed", output: "looks fine" }],
    ["turn.settled", { turnId: "t", outcome: "completed" }],
  ]);
  const child = stream("session_child1", [
    ["session.started", { parent: { sessionId: "session_root01", callId: "a1" }, runtime: { agentName: "reviewer" } }],
    ["call.requested", { callId: "r", capability: { kind: "tool", name: "read_file" }, input: { path: "src/a.js" } }],
    ["call.settled", { callId: "r", outcome: "completed", output: { content: `1: const key = "${SECRET}"`, truncated: false } }],
  ]);
  return new Map([[root.sessionId, root.records], [child.sessionId, child.records]]);
}

test("live feed sends folded, redacted receipts and follows only real sub-agent sessions", async () => {
  const data = sessions();
  const opened: string[] = [];
  async function* open(id: string) {
    opened.push(id);
    for (const rec of data.get(id) ?? []) yield rec;
    yield { $eve: "stream.ended" };
  }
  const snaps = [];
  for await (const s of liveReceipts("session_root01", open, { debounceMs: 0, retries: 0 })) snaps.push(s);
  assert.ok(snaps.length >= 1);
  const last = snaps.at(-1)!;
  assert.equal(last.ended, true);
  assert.equal(last.receipt.working, false);
  assert.deepEqual(last.receipt.lanes.map((l) => l.id), ["session_child1"]);
  assert.ok(last.receipt.entries.some((e) => e.lane === "session_child1" && e.kind === "read"));
  assert.deepEqual(opened.sort(), ["session_child1", "session_root01"], "invalid child ids are never opened");
  const wire = snaps.map((s) => JSON.stringify(s)).join("\n");
  assert.ok(!wire.includes(SECRET), "no secret on the wire");
  assert.ok(!wire.includes(RAW), "no raw tool output on the wire");
});

test("a dropped stream reconnects without duplicating rows", async () => {
  const data = sessions();
  let calls = 0;
  async function* open(id: string) {
    const recs = data.get(id) ?? [];
    if (id === "session_root01" && calls++ === 0) {
      for (const rec of recs.slice(0, 5)) yield rec;
      return; // closed early, no end marker
    }
    for (const rec of recs) yield rec;
    yield { $eve: "stream.ended" };
  }
  let last;
  for await (const s of liveReceipts("session_root01", open, { debounceMs: 0, retries: 2 })) last = s;
  const ids = last!.receipt.entries.map((e) => e.id);
  assert.equal(new Set(ids).size, ids.length);
  assert.equal(calls, 2);
});

test("sub-agent sessions are not served as roots", async () => {
  const data = sessions();
  const open = async function* (id: string) { for (const rec of data.get(id) ?? []) yield rec; };
  assert.equal(await isSubSession(open, "session_child1"), true);
  assert.equal(await isSubSession(open, "session_root01"), false);
});

test("the end marker gets its own snapshot even when the receipt no longer changes", async () => {
  const data = sessions();
  async function* open(id: string) {
    for (const rec of data.get(id) ?? []) yield rec;
    // the end marker arrives well after the last record has been folded and sent
    await new Promise((r) => setTimeout(r, 40));
    yield { $eve: "stream.ended" };
  }
  const snaps = [];
  for await (const s of liveReceipts("session_root01", open, { debounceMs: 0, retries: 0 })) snaps.push(s);
  assert.equal(snaps.at(-1)!.ended, true);
});
