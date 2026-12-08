// run-receipts CLI: render receipts from recorded streams, fetch one from a running eve app,
// or watch any eve app live without installing the extension.
import { readFile, writeFile, mkdir, rename, rm } from "node:fs/promises";
import { randomBytes } from "node:crypto";
import { createServer } from "node:http";
import { basename, join, resolve } from "node:path";
import { foldReceipt } from "../extension/lib/fold.ts";
import { renderReceiptHtml } from "../extension/lib/html.ts";
import { renderTranscript } from "../extension/lib/text.ts";
import { renderLiveHtml } from "../extension/lib/live.ts";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import { collectSessions, isSubSession } from "../extension/lib/collect.ts";
import { containedPath, isSessionId } from "../extension/lib/ids.ts";
import { liveReceipts } from "../extension/lib/live-feed.ts";
import type { SessionStream } from "../extension/lib/types.ts";

/**
 * Write `name` inside `dir`. The body goes to a fresh temp file (exclusive create, so a planted link is never
 * followed) and is renamed over the destination, which replaces a link at that name instead of writing through it.
 */
async function writeContained(dir: string, name: string, body: string): Promise<void> {
  const target = containedPath(dir, name);
  const tmp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, body, { flag: "wx" });
    await rename(tmp, target);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}

const HELP = `run-receipts — activity-log receipts for eve agent runs

Usage:
  run-receipts render <root.ndjson> [child.ndjson ...] [-o receipt.html] [--txt t.txt] [--json r.json]
      Fold recorded session streams into a receipt. A file named <sessionId>.ndjson
      uses its stem as the session id; pass id=path to name it explicitly.
  run-receipts fetch <eve-url> <sessionId> [-o dir] [-H "Header: value"] [--raw]
      Read a session and its sub-agent sessions from a running eve app (follow=false)
      and write <sessionId>.html, .txt and .json. --raw also writes the unredacted
      .ndjson streams (raw session data: don't share them).
  run-receipts watch <eve-url> <sessionId> [--port 4747] [-H "Header: value"]
      Serve the live view of that one run on 127.0.0.1, no extension needed.

Options:
  --tz <IANA zone>    Time zone for row times (default: this machine's)
  --theme light|dark  Force a theme in the static receipt (default: follows the viewer)
  --agent <name>      Display name for the main agent
`;

const BOOLEAN_FLAGS = new Set(["raw"]);

function args(argv: string[]) {
  const pos: string[] = [];
  const opt: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("-")) {
      const k = a.replace(/^-+/, "");
      const v = !BOOLEAN_FLAGS.has(k) && argv[i + 1] !== undefined && !argv[i + 1]!.startsWith("--") ? argv[++i]! : "true";
      (opt[k] ??= []).push(v);
    } else pos.push(a);
  }
  return { pos, opt, one: (k: string, d?: string) => opt[k]?.[0] ?? d };
}

function headersOf(list: string[] = []): Record<string, string> {
  const h: Record<string, string> = {};
  for (const line of list) {
    const i = line.indexOf(":");
    if (i > 0) h[line.slice(0, i).trim()] = line.slice(i + 1).trim();
  }
  return h;
}

async function* httpStream(url: string, headers: Record<string, string>, signal?: AbortSignal): AsyncIterable<unknown> {
  const res = await fetch(url, { headers: { accept: "application/x-ndjson", ...headers }, signal });
  if (!res.ok || !res.body) throw new Error(`GET ${url} → HTTP ${res.status}`);
  let buf = "";
  for await (const chunk of res.body.pipeThrough(new TextDecoderStream())) {
    buf += chunk;
    const nl = buf.lastIndexOf("\n");
    if (nl < 0) continue;
    for (const rec of parseNdjson(buf.slice(0, nl))) yield rec;
    buf = buf.slice(nl + 1);
  }
  for (const rec of parseNdjson(buf)) yield rec;
}

async function main() {
  const [cmd, ...rest] = process.argv.slice(2);
  const a = args(rest);
  const tz = a.one("tz");
  const agentName = a.one("agent");
  if (!cmd || cmd === "help" || cmd === "--help" || cmd === "-h") return void process.stdout.write(HELP);

  if (cmd === "render") {
    if (!a.pos.length) throw new Error("render: give at least one .ndjson stream");
    const streams: SessionStream[] = [];
    for (const p of a.pos) {
      const [id, path] = p.includes("=") ? (p.split("=", 2) as [string, string]) : [basename(p).replace(/\.ndjson$/, ""), p];
      streams.push({ sessionId: id, records: parseNdjson(await readFile(path, "utf8")) });
    }
    const receipt = foldReceipt(streams, { final: true, agentName });
    const theme = a.one("theme") as "light" | "dark" | undefined;
    const out = a.one("o") ?? a.one("out") ?? "receipt.html";
    await writeFile(out, renderReceiptHtml(receipt, { timeZone: tz, theme }));
    if (a.one("txt")) await writeFile(a.one("txt")!, renderTranscript(receipt, { timeZone: tz }));
    if (a.one("json")) await writeFile(a.one("json")!, JSON.stringify(receipt, null, 2));
    process.stdout.write(renderTranscript(receipt, { timeZone: tz }));
    process.stderr.write(`\nwrote ${out}\n`);
    return;
  }

  if (cmd === "fetch") {
    const [url, sessionId] = a.pos;
    if (!url || !sessionId) throw new Error("fetch: run-receipts fetch <eve-url> <sessionId>");
    if (!isSessionId(sessionId)) throw new Error(`fetch: not a session id: ${JSON.stringify(sessionId)}`);
    const headers = headersOf(a.opt.H ?? a.opt.header);
    const base = url.replace(/\/$/, "");
    const streams = await collectSessions(sessionId, (id) => httpStream(`${base}/eve/v1/session/${encodeURIComponent(id)}/stream?follow=false`, headers));
    const dir = resolve(a.one("o") ?? ".");
    await mkdir(dir, { recursive: true });
    const raw = a.one("raw") === "true";
    // Every file name is a validated session id, and every path must stay inside the output directory.
    if (raw) for (const s of streams) if (isSessionId(s.sessionId)) await writeContained(dir, `${s.sessionId}.ndjson`, s.records.map((r) => JSON.stringify(r)).join("\n") + "\n");
    const receipt = foldReceipt(streams, { final: true, agentName });
    await writeContained(dir, `${sessionId}.html`, renderReceiptHtml(receipt, { timeZone: tz }));
    await writeContained(dir, `${sessionId}.txt`, renderTranscript(receipt, { timeZone: tz }));
    await writeContained(dir, `${sessionId}.json`, JSON.stringify(receipt, null, 2));
    process.stdout.write(renderTranscript(receipt, { timeZone: tz }));
    process.stderr.write(`\nwrote ${join(dir, sessionId)}.{html,txt,json}${raw ? ` and ${streams.length} raw stream file(s)` : ""}\n`);
    return;
  }

  if (cmd === "watch") {
    const [url, sessionId] = a.pos;
    if (!url || !sessionId) throw new Error("watch: run-receipts watch <eve-url> <sessionId>");
    const headers = headersOf(a.opt.H ?? a.opt.header);
    const base = url.replace(/\/$/, "");
    const port = Number(a.one("port", "4747"));
    if (!isSessionId(sessionId)) throw new Error(`watch: not a session id: ${JSON.stringify(sessionId)}`);
    const follow = (sid: string, signal?: AbortSignal) => httpStream(`${base}/eve/v1/session/${encodeURIComponent(sid)}/stream${signal ? "" : "?follow=false"}`, headers, signal);
    const server = createServer(async (req, res) => {
      // Only this machine, only this run: refuse other Host headers (DNS rebinding) and other session ids.
      if (!/^(127\.0\.0\.1|localhost)(:\d+)?$/i.test(req.headers.host ?? "")) {
        res.writeHead(403);
        return void res.end("Forbidden");
      }
      const u = new URL(req.url ?? "/", "http://127.0.0.1");
      if (u.pathname === "/") {
        res.writeHead(302, { location: `/eve/v1/receipts/${sessionId}` });
        return void res.end();
      }
      const m = /^\/eve\/v1\/receipts\/([A-Za-z0-9_-]{6,128})(\/live|\/receipt\.html)?$/.exec(u.pathname);
      if (!m || m[1] !== sessionId) {
        res.writeHead(404);
        return void res.end("Not found");
      }
      try {
        if (!m[2]) {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          return void res.end(renderLiveHtml({ sessionId, timeZone: tz, agentName }));
        }
        if (m[2] === "/receipt.html") {
          const streams = await collectSessions(sessionId, (sid) => follow(sid));
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          return void res.end(renderReceiptHtml(foldReceipt(streams, { final: true, agentName }), { timeZone: tz }));
        }
        if (await isSubSession((sid) => follow(sid), sessionId)) {
          res.writeHead(404);
          return void res.end("Open the run's root session; sub-agent sessions are shown inside it.");
        }
        // Folded and redacted here; the browser gets receipts, never raw session data.
        const abort = new AbortController();
        req.on("close", () => abort.abort());
        res.writeHead(200, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" });
        for await (const snap of liveReceipts(sessionId, (sid, signal) => follow(sid, signal), { agentName }, abort.signal)) {
          if (!res.write(JSON.stringify(snap) + "\n")) await new Promise((ok) => res.once("drain", ok));
        }
        res.end();
      } catch (err) {
        if (!res.headersSent) res.writeHead(502);
        res.end(String((err as Error).message ?? err));
      }
    });
    server.listen(port, "127.0.0.1", () => process.stderr.write(`live view: http://127.0.0.1:${port}/eve/v1/receipts/${sessionId}\n`));
    return;
  }
  throw new Error(`unknown command: ${cmd}\n\n${HELP}`);
}

main().catch((err) => {
  process.stderr.write(`run-receipts: ${(err as Error).message ?? err}\n`);
  process.exit(1);
});
