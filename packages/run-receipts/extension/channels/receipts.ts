import { defineChannel, GET } from "eve/channels";
import extension from "../extension";
import { checkAccess, SESSION_ID } from "../lib/access.ts";
import { collectSessions } from "../lib/collect.ts";
import { foldReceipt } from "../lib/fold.ts";
import { renderReceiptHtml } from "../lib/html.ts";
import { renderLiveHtml } from "../lib/live.ts";
import { renderTranscript } from "../lib/text.ts";
import { liveReceipts, snapshotBody } from "../lib/live-feed.ts";
import { probeSession, refusal } from "../lib/collect.ts";

const noStore = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

function guard(request: Request, sessionId: string | undefined): Response | undefined {
  const denied = checkAccess(request, extension.config);
  if (denied) return denied;
  if (!sessionId || !SESSION_ID.test(sessionId)) return new Response("Bad session id", { status: 400 });
  return undefined;
}

const text = (status: number, body: string) => new Response(body, { status, headers: { "content-type": "text/plain; charset=utf-8", ...noStore } });

/** Every route serves root sessions only; a sub-agent session is part of its parent's receipt. */
async function rootGuard(request: Request, sessionId: string | undefined, attachSession: (id: string) => any): Promise<Response | undefined> {
  const bad = guard(request, sessionId);
  if (bad) return bad;
  const no = refusal(await probeSession((id) => attachSession(id).stream({ follow: false }), sessionId!));
  if (no) return text(no.status, no.body);
  return undefined;
}

async function finalReceipt(attachSession: (id: string) => any, sessionId: string) {
  const cfg = extension.config;
  const streams = await collectSessions(sessionId, (id) => attachSession(id).stream({ follow: false }));
  return foldReceipt(streams, { agentName: cfg.agentName, narration: cfg.narration, timeScale: cfg.timeScale });
}

export default defineChannel({
  routes: [
    // Live view: open in a browser while the agent works.
    GET("/eve/v1/receipts/:sessionId", async (request, { attachSession, params }) => {
      const bad = await rootGuard(request, params.sessionId, attachSession);
      if (bad) return bad;
      const cfg = extension.config;
      const token = cfg.access === "token" ? new URL(request.url).searchParams.get("token") ?? undefined : undefined;
      const html = renderLiveHtml({ sessionId: params.sessionId!, token, timeZone: cfg.timeZone, agentName: cfg.agentName, narration: cfg.narration });
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", ...noStore } });
    }),
    // Snapshots for the live view: folded and redacted on the server, one receipt per line. The server follows
    // the opened session and the sub-agent sessions it opens; the browser never chooses which session to read
    // and never receives raw session data.
    GET("/eve/v1/receipts/:sessionId/live", async (request, { attachSession, params }) => {
      const bad = await rootGuard(request, params.sessionId, attachSession);
      if (bad) return bad;
      const cfg = extension.config;
      const abort = new AbortController();
      request.signal?.addEventListener("abort", () => abort.abort(), { once: true });
      const snapshots = liveReceipts(params.sessionId!, (id, signal) => attachSession(id).stream({ signal }), { agentName: cfg.agentName, narration: cfg.narration, timeScale: cfg.timeScale }, abort.signal);
      return new Response(snapshotBody(snapshots, abort), { headers: { "content-type": "application/x-ndjson; charset=utf-8", ...noStore } });
    }),
    // The finished, self-contained receipt (zero network) and its plain-text transcript.
    GET("/eve/v1/receipts/:sessionId/receipt.html", async (request, { attachSession, params }) => {
      const bad = await rootGuard(request, params.sessionId, attachSession);
      if (bad) return bad;
      const receipt = await finalReceipt(attachSession, params.sessionId!);
      return new Response(renderReceiptHtml(receipt, { timeZone: extension.config.timeZone }), {
        headers: { "content-type": "text/html; charset=utf-8", "content-disposition": `inline; filename="receipt-${params.sessionId}.html"`, ...noStore },
      });
    }),
    GET("/eve/v1/receipts/:sessionId/transcript.txt", async (request, { attachSession, params }) => {
      const bad = await rootGuard(request, params.sessionId, attachSession);
      if (bad) return bad;
      const receipt = await finalReceipt(attachSession, params.sessionId!);
      return new Response(renderTranscript(receipt, { timeZone: extension.config.timeZone }), { headers: { "content-type": "text/plain; charset=utf-8", ...noStore } });
    }),
    GET("/eve/v1/receipts/:sessionId/receipt.json", async (request, { attachSession, params }) => {
      const bad = await rootGuard(request, params.sessionId, attachSession);
      if (bad) return bad;
      return Response.json(await finalReceipt(attachSession, params.sessionId!), { headers: noStore });
    }),
  ],
});
