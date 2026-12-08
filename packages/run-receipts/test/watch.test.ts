import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { resolve } from "node:path";
import { probeSession } from "../extension/lib/collect.ts";
import { stream } from "./helpers.ts";

const CLI = resolve(import.meta.dirname, "../src/cli.ts");

const root = stream("session_root01", [
  ["session.started", { runtime: { agentName: "atlas" } }],
  ["delivery.consumed", { parts: [{ kind: "text", text: "Fix" }] }],
  ["turn.settled", { turnId: "t", outcome: "completed" }],
]);
const sub = stream("session_child1", [["session.started", { parent: { sessionId: "session_root01", callId: "a1" }, runtime: { agentName: "reviewer" } }]]);
const ndjson = (s: { records: unknown[] }) => s.records.map((r) => JSON.stringify(r)).join("\n") + "\n";

test("probeSession tells root, sub-agent, missing and unreadable sessions apart", async () => {
  const open = (id: string) => (async function* () {
    if (id === "session_root01") yield* root.records;
    else if (id === "session_child1") yield* sub.records;
    else if (id === "session_empty0") return;
    else if (id === "session_flaky0") throw new Error("socket hang up");
    else throw Object.assign(new Error("HTTP 404"), { status: 404 });
  })();
  assert.equal(await probeSession(open, "session_root01"), "root");
  assert.equal(await probeSession(open, "session_child1"), "sub");
  assert.equal(await probeSession(open, "session_nope000"), "missing");
  assert.equal(await probeSession(open, "session_empty0"), "missing");
  assert.equal(await probeSession(open, "session_flaky0"), "error");
});

test("cli watch applies the root-session check on every route and fails fast for a missing session", async () => {
  const eve = createServer((req, res) => {
    const m = /\/eve\/v1\/session\/([^/]+)\/stream/.exec(req.url ?? "");
    const id = m ? decodeURIComponent(m[1]!) : "";
    if (id === "session_root01") { res.writeHead(200, { "content-type": "application/x-ndjson" }); return void res.end(ndjson(root) + JSON.stringify({ $eve: "stream.ended" }) + "\n"); }
    if (id === "session_child1") { res.writeHead(200, { "content-type": "application/x-ndjson" }); return void res.end(ndjson(sub)); }
    res.writeHead(404, { "content-type": "application/json" });
    res.end('{"error":"Session not found.","ok":false}');
  });
  await new Promise<void>((ok) => eve.listen(0, "127.0.0.1", ok));
  const evePort = (eve.address() as any).port;
  const watchPort = 20000 + Math.floor(Math.random() * 20000);
  const procs: Array<ReturnType<typeof spawn>> = [];
  const start = (sid: string, port: number) => new Promise<void>((ok, fail) => {
    const p = spawn(process.execPath, [CLI, "watch", `http://127.0.0.1:${evePort}`, sid, "--port", String(port)], { stdio: ["ignore", "ignore", "pipe"] });
    procs.push(p);
    p.stderr.on("data", (b) => /live view:/.test(String(b)) && ok());
    p.on("error", fail);
  });
  try {
    const routes = (sid: string) => [`/eve/v1/receipts/${sid}`, `/eve/v1/receipts/${sid}/receipt.html`, `/eve/v1/receipts/${sid}/live`];
    for (const [sid, port, want] of [["session_nope000", watchPort, 404], ["session_child1", watchPort + 1, 404], ["session_root01", watchPort + 2, 200]] as const) {
      await start(sid, port);
      for (const path of routes(sid)) {
        const t0 = Date.now();
        const res = await fetch(`http://127.0.0.1:${port}${path}`);
        assert.equal(res.status, want, `${sid} ${path}`);
        if (want === 404) {
          assert.ok(Date.now() - t0 < 3000, `${path} failed fast`);
          assert.match(await res.text(), /Session not found|root session/);
        } else {
          await res.body?.cancel();
        }
      }
    }
  } finally {
    for (const p of procs) p.kill();
    eve.close();
  }
});

test("probeSession treats eve's own missing-session error as missing, not unreadable", async () => {
  class WorkflowRunNotFoundError extends Error {
    constructor() { super('No host in this realm holds session "session_nope000".'); this.name = "WorkflowRunNotFoundError"; }
  }
  const open = () => ({ [Symbol.asyncIterator]() { return { next: async () => { throw new WorkflowRunNotFoundError(); } }; } }) as AsyncIterable<unknown>;
  assert.equal(await probeSession(open as any, "session_nope000"), "missing");
});
