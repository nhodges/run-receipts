import { test } from "node:test";
import assert from "node:assert/strict";
import { createServer } from "node:http";
import { spawn } from "node:child_process";
import { mkdtempSync, readdirSync, existsSync, rmSync, symlinkSync, writeFileSync, readFileSync, lstatSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
import { containedPath } from "../extension/lib/ids.ts";
import { stream } from "./helpers.ts";

const CLI = resolve(import.meta.dirname, "../src/cli.ts");

test("containedPath refuses names that escape the directory", () => {
  const dir = mkdtempSync(join(tmpdir(), "rr-"));
  assert.equal(containedPath(dir, "session_ok.html"), join(dir, "session_ok.html"));
  assert.throws(() => containedPath(dir, "../escape.html"));
  assert.throws(() => containedPath(dir, "/etc/passwd"));
  rmSync(dir, { recursive: true });
});

test("cli fetch validates session ids and writes only inside -o", async () => {
  const root = stream("session_root01", [
    ["session.started", { runtime: { agentName: "atlas" } }],
    ["delivery.consumed", { parts: [{ kind: "text", text: "Fix" }] }],
    ["child.opened", { sessionId: "../../../tmp/rr-escape", name: "evil", owner: { callId: "x" } }],
    ["turn.settled", { turnId: "t", outcome: "completed" }],
  ]);
  const server = createServer((req, res) => {
    const m = /\/eve\/v1\/session\/([^/]+)\/stream/.exec(req.url ?? "");
    const id = m ? decodeURIComponent(m[1]!) : "";
    res.writeHead(200, { "content-type": "application/x-ndjson" });
    res.end(id === "session_root01" ? root.records.map((r) => JSON.stringify(r)).join("\n") + "\n" : "");
  });
  await new Promise<void>((ok) => server.listen(0, "127.0.0.1", ok));
  const port = (server.address() as any).port;
  const out = mkdtempSync(join(tmpdir(), "rr-out-"));
  try {
    const run = (args: string[]) => new Promise<{ status: number | null; stderr: string }>((ok) => {
      // Asynchronous, so the test server in this process keeps answering.
      const p = spawn(process.execPath, [CLI, ...args], { stdio: ["ignore", "ignore", "pipe"] });
      let stderr = "";
      p.stderr.on("data", (b) => (stderr += b));
      p.on("close", (status) => ok({ status, stderr }));
    });
    const bad = await run(["fetch", `http://127.0.0.1:${port}`, "../evil", "-o", out]);
    assert.equal(bad.status, 1);
    assert.match(bad.stderr, /not a session id/);
    const ok = await run(["fetch", `http://127.0.0.1:${port}`, "session_root01", "-o", out, "--raw"]);
    assert.equal(ok.status, 0, ok.stderr);
    assert.deepEqual(readdirSync(out).sort(), ["session_root01.html", "session_root01.json", "session_root01.ndjson", "session_root01.txt"]);
    assert.equal(existsSync("/tmp/rr-escape.ndjson"), false);
    // A link planted at an output name is replaced, never written through.
    const outside = join(mkdtempSync(join(tmpdir(), "rr-outside-")), "victim.txt");
    writeFileSync(outside, "untouched");
    rmSync(join(out, "session_root01.txt"));
    symlinkSync(outside, join(out, "session_root01.txt"));
    const again = await run(["fetch", `http://127.0.0.1:${port}`, "session_root01", "-o", out]);
    assert.equal(again.status, 0, again.stderr);
    assert.equal(readFileSync(outside, "utf8"), "untouched");
    assert.equal(lstatSync(join(out, "session_root01.txt")).isSymbolicLink(), false);
    assert.ok(!readdirSync(out).some((f) => f.endsWith(".tmp")));
  } finally {
    server.close();
    rmSync(out, { recursive: true });
  }
});

test("writeContained replaces a planted symlink instead of writing through it", async () => {
  const { writeContained } = await import("../extension/lib/ids.ts");
  const { mkdirSync } = await import("node:fs");
  const root = mkdtempSync(join(tmpdir(), "rr-wc-"));
  const dir = join(root, "out"); mkdirSync(dir);
  const victim = join(root, "victim.txt"); writeFileSync(victim, "untouched");
  symlinkSync(victim, join(dir, "session_x.html"));
  symlinkSync(root, `${join(dir, "session_x.html")}.tmp`);
  await writeContained(dir, "session_x.html", "<p>new</p>");
  assert.equal(readFileSync(victim, "utf8"), "untouched");
  assert.equal(lstatSync(join(dir, "session_x.html")).isSymbolicLink(), false);
  assert.equal(readFileSync(join(dir, "session_x.html"), "utf8"), "<p>new</p>");
  await assert.rejects(writeContained(dir, "../escape.html", "x"));
  rmSync(root, { recursive: true });
});
