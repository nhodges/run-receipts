// run-receipts CLI: render receipts from recorded streams, fetch one from a running eve app,
// or watch any eve app live without installing the extension.
import { readFile, writeFile, mkdir } from "node:fs/promises";
import { createServer } from "node:http";
import { basename, join, resolve } from "node:path";
import { foldReceipt } from "../extension/lib/fold.ts";
import { renderReceiptHtml } from "../extension/lib/html.ts";
import { renderTranscript } from "../extension/lib/text.ts";
import { renderLiveHtml } from "../extension/lib/live.ts";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import { collectSessions } from "../extension/lib/collect.ts";
import type { SessionStream } from "../extension/lib/types.ts";

const HELP = `run-receipts — activity-log receipts for eve agent runs

Usage:
  run-receipts render <root.ndjson> [child.ndjson ...] [-o receipt.html] [--txt t.txt] [--json r.json]
      Fold recorded session streams into a receipt. A file named <sessionId>.ndjson
      uses its stem as the session id; pass id=path to name it explicitly.
  run-receipts fetch <eve-url> <sessionId> [-o dir] [-H "Header: value"]
      Read a session and its sub-agent sessions from a running eve app (follow=false)
      and write <sessionId>.html, .txt, .json and the raw .ndjson streams.
  run-receipts watch <eve-url> <sessionId> [--port 4747] [-H "Header: value"]
      Serve the live view on localhost for any eve app, no extension needed.

Options:
  --tz <IANA zone>    Time zone for row times (default: this machine's)
  --theme light|dark  Force a theme in the static receipt (default: follows the viewer)
  --agent <name>      Display name for the main agent
`;

function args(argv: string[]) {
  const pos: string[] = [];
  const opt: Record<string, string[]> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (a.startsWith("-")) {
      const k = a.replace(/^-+/, "");
      const v = argv[i + 1] !== undefined && !argv[i + 1]!.startsWith("--") ? argv[++i]! : "true";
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

async function* httpStream(url: string, headers: Record<string, string>): AsyncIterable<unknown> {
  const res = await fetch(url, { headers: { accept: "application/x-ndjson", ...headers } });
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
    const headers = headersOf(a.opt.H ?? a.opt.header);
    const base = url.replace(/\/$/, "");
    const streams = await collectSessions(sessionId, (id) => httpStream(`${base}/eve/v1/session/${encodeURIComponent(id)}/stream?follow=false`, headers));
    const dir = resolve(a.one("o") ?? ".");
    await mkdir(dir, { recursive: true });
    for (const s of streams) await writeFile(join(dir, `${s.sessionId}.ndjson`), s.records.map((r) => JSON.stringify(r)).join("\n") + "\n");
    const receipt = foldReceipt(streams, { final: true, agentName });
    await writeFile(join(dir, `${sessionId}.html`), renderReceiptHtml(receipt, { timeZone: tz }));
    await writeFile(join(dir, `${sessionId}.txt`), renderTranscript(receipt, { timeZone: tz }));
    await writeFile(join(dir, `${sessionId}.json`), JSON.stringify(receipt, null, 2));
    process.stdout.write(renderTranscript(receipt, { timeZone: tz }));
    process.stderr.write(`\nwrote ${join(dir, sessionId)}.{html,txt,json} and ${streams.length} stream file(s)\n`);
    return;
  }

  if (cmd === "watch") {
    const [url, sessionId] = a.pos;
    if (!url || !sessionId) throw new Error("watch: run-receipts watch <eve-url> <sessionId>");
    const headers = headersOf(a.opt.H ?? a.opt.header);
    const base = url.replace(/\/$/, "");
    const port = Number(a.one("port", "4747"));
    const server = createServer(async (req, res) => {
      const u = new URL(req.url ?? "/", "http://127.0.0.1");
      const m = /^\/eve\/v1\/receipts\/([A-Za-z0-9_-]{6,128})(\/stream|\/receipt\.html)?$/.exec(u.pathname);
      if (u.pathname === "/" ) {
        res.writeHead(302, { location: `/eve/v1/receipts/${sessionId}` });
        return void res.end();
      }
      if (!m) {
        res.writeHead(404);
        return void res.end("Not found");
      }
      const id = m[1]!;
      try {
        if (!m[2]) {
          res.writeHead(200, { "content-type": "text/html; charset=utf-8", "cache-control": "no-store" });
          return void res.end(renderLiveHtml({ sessionId: id, timeZone: tz, agentName }));
        }
        if (m[2] === "/receipt.html") {
          const streams = await collectSessions(id, (sid) => httpStream(`${base}/eve/v1/session/${encodeURIComponent(sid)}/stream?follow=false`, headers));
          res.writeHead(200, { "content-type": "text/html; charset=utf-8" });
          return void res.end(renderReceiptHtml(foldReceipt(streams, { final: true, agentName }), { timeZone: tz }));
        }
        const upstream = await fetch(`${base}/eve/v1/session/${encodeURIComponent(id)}/stream`, { headers });
        res.writeHead(upstream.status, { "content-type": "application/x-ndjson; charset=utf-8", "cache-control": "no-store" });
        if (!upstream.body) return void res.end();
        req.on("close", () => void upstream.body?.cancel().catch(() => {}));
        for await (const chunk of upstream.body) res.write(chunk);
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
