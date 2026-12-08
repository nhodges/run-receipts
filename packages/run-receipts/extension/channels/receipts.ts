import { defineChannel, GET } from "eve/channels";
import extension from "../extension";
import { checkAccess, SESSION_ID } from "../lib/access.ts";
import { collectSessions } from "../lib/collect.ts";
import { foldReceipt } from "../lib/fold.ts";
import { renderReceiptHtml } from "../lib/html.ts";
import { renderLiveHtml } from "../lib/live.ts";
import { renderTranscript } from "../lib/text.ts";

const noStore = { "cache-control": "no-store", "x-content-type-options": "nosniff", "referrer-policy": "no-referrer" };

function guard(request: Request, sessionId: string | undefined): Response | undefined {
  const denied = checkAccess(request, extension.config);
  if (denied) return denied;
  if (!sessionId || !SESSION_ID.test(sessionId)) return new Response("Bad session id", { status: 400 });
  return undefined;
}

async function finalReceipt(attachSession: (id: string) => any, sessionId: string) {
  const cfg = extension.config;
  const streams = await collectSessions(sessionId, (id) => attachSession(id).stream({ follow: false }));
  return foldReceipt(streams, { agentName: cfg.agentName, narration: cfg.narration });
}

export default defineChannel({
  routes: [
    // Live view: open in a browser while the agent works.
    GET("/eve/v1/receipts/:sessionId", async (request, { params }) => {
      const bad = guard(request, params.sessionId);
      if (bad) return bad;
      const cfg = extension.config;
      const token = cfg.access === "token" ? new URL(request.url).searchParams.get("token") ?? undefined : undefined;
      const html = renderLiveHtml({ sessionId: params.sessionId!, token, timeZone: cfg.timeZone, agentName: cfg.agentName, narration: cfg.narration });
      return new Response(html, { headers: { "content-type": "text/html; charset=utf-8", ...noStore } });
    }),
    // Event stream for the live view (this session or any sub-agent session it opened).
    GET("/eve/v1/receipts/:sessionId/stream", async (request, { attachSession, params }) => {
      const bad = guard(request, params.sessionId);
      if (bad) return bad;
      const iterator = attachSession(params.sessionId!).stream({ signal: request.signal })[Symbol.asyncIterator]();
      const first = await iterator.next();
      let firstPending = true;
      const encoder = new TextEncoder();
      const body = new ReadableStream<Uint8Array>({
        async pull(controller) {
          const next = firstPending ? first : await iterator.next();
          firstPending = false;
          if (next.done) controller.close();
          else controller.enqueue(encoder.encode(JSON.stringify(next.value) + "\n"));
        },
        async cancel() {
          await iterator.return?.();
        },
      });
      return new Response(body, { headers: { "content-type": "application/x-ndjson; charset=utf-8", ...noStore } });
    }),
    // The finished, self-contained receipt (zero network) and its plain-text transcript.
    GET("/eve/v1/receipts/:sessionId/receipt.html", async (request, { attachSession, params }) => {
      const bad = guard(request, params.sessionId);
      if (bad) return bad;
      const receipt = await finalReceipt(attachSession, params.sessionId!);
      return new Response(renderReceiptHtml(receipt, { timeZone: extension.config.timeZone }), {
        headers: { "content-type": "text/html; charset=utf-8", "content-disposition": `inline; filename="receipt-${params.sessionId}.html"`, ...noStore },
      });
    }),
    GET("/eve/v1/receipts/:sessionId/transcript.txt", async (request, { attachSession, params }) => {
      const bad = guard(request, params.sessionId);
      if (bad) return bad;
      const receipt = await finalReceipt(attachSession, params.sessionId!);
      return new Response(renderTranscript(receipt, { timeZone: extension.config.timeZone }), { headers: { "content-type": "text/plain; charset=utf-8", ...noStore } });
    }),
    GET("/eve/v1/receipts/:sessionId/receipt.json", async (request, { attachSession, params }) => {
      const bad = guard(request, params.sessionId);
      if (bad) return bad;
      return Response.json(await finalReceipt(attachSession, params.sessionId!), { headers: noStore });
    }),
  ],
});
