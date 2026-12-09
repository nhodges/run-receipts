// Run the example end to end: fresh copy of ./fixture, `eve dev`, one session, receipt on disk.
// Usage: node scripts/demo.mjs [--pace 1400] [--port 2100] [--keep]
// --pace is the time per step in ms (0 = as fast as it goes). The receipt's clock is stretched so one step reads as one minute.
import { spawn } from "node:child_process";
import { cp, rm, mkdir, readFile } from "node:fs/promises";
import { resolve } from "node:path";

const arg = (k, d) => { const i = process.argv.indexOf(`--${k}`); return i > 0 ? process.argv[i + 1] : d; };
const port = Number(arg("port", "2100"));
const pace = arg("pace", "1400");
const timeScale = Number(pace) > 0 ? String(60_000 / Number(pace)) : "";
const keep = process.argv.includes("--keep");
const here = resolve(import.meta.dirname, "..");
const ws = resolve(here, ".demo-workspace");

await rm(ws, { recursive: true, force: true });
await cp(resolve(here, "fixture"), ws, { recursive: true });
await mkdir(resolve(here, ".run-receipts"), { recursive: true });

const dev = spawn("pnpm", ["exec", "eve", "dev", "--no-ui", "--no-default-extensions", "--port", String(port)], {
  cwd: here,
  env: { ...process.env, DEMO_WORKSPACE: ws, DEMO_PACE_MS: pace, DEMO_TIME_SCALE: timeScale, PORT: String(port) },
  stdio: ["ignore", "pipe", "pipe"],
  detached: true,
});
const stop = () => { try { process.kill(-dev.pid, "SIGTERM"); } catch {} };
process.on("exit", () => { if (!keep) stop(); });
let log = "";
const ready = new Promise((ok, fail) => {
  const on = (b) => { log += b; process.stderr.write(b); if (/ready at/.test(log)) ok(); };
  dev.stdout.on("data", on);
  dev.stderr.on("data", on);
  dev.on("exit", (c) => fail(new Error(`eve dev exited ${c}`)));
});
await ready;
const base = `http://127.0.0.1:${port}`;
const res = await fetch(`${base}/eve/v1/session`, {
  method: "POST",
  headers: { "content-type": "application/json" },
  body: JSON.stringify({ message: "Fix the invoice rounding" }),
});
const { sessionId } = await res.json();
console.log(`\nsession ${sessionId}\nlive view: ${base}/eve/v1/receipts/${sessionId}\n`);

// Wait for the turn to settle, then for the hook to write the receipt.
const deadline = Date.now() + 180_000;
const out = resolve(here, ".run-receipts", `${sessionId}.html`);
for (;;) {
  if (log.includes(`${sessionId}.html`)) break;
  if (Date.now() > deadline) { stop(); throw new Error("timed out waiting for the receipt"); }
  await new Promise((r) => setTimeout(r, 500));
}
console.log(`receipt: ${out}`);
console.log(await readFile(out.replace(/\.html$/, ".txt"), "utf8"));
if (!keep) stop();
else console.log(`eve dev still running on ${base} (pid ${dev.pid})`);
