import { defineHook } from "eve/hooks";
import extension from "../extension";
import { collectSessions, isSubSession } from "../lib/collect.ts";
import { containedPath, isSessionId } from "../lib/ids.ts";
import { foldReceipt } from "../lib/fold.ts";
import { renderReceiptHtml } from "../lib/html.ts";
import { renderTranscript } from "../lib/text.ts";

/** At the end of every turn, write a self-contained receipt for the session so far. */
export default defineHook({
  events: {
    async "session.started"(event, ctx) {
      if ((event.data as any)?.parent) return;
      const port = process.env.PORT ?? "2000";
      console.info(`[run-receipts] live view: http://127.0.0.1:${port}/eve/v1/receipts/${ctx.session.id}`);
    },
    async "turn.settled"(_event, ctx) {
      const cfg = extension.config;
      if (cfg.dir === false || !isSessionId(ctx.session.id)) return;
      try {
        const { sessions } = await import("eve/server");
        const { mkdir, writeFile, rename } = await import("node:fs/promises");
        const { resolve } = await import("node:path");
        const open = (id: string) => sessions.attach(id).stream({ follow: false }) as AsyncIterable<unknown>;
        // Sub-agent sessions are written as part of their parent's receipt.
        if (await isSubSession(open, ctx.session.id)) return;
        const streams = await collectSessions(ctx.session.id, open);
        const receipt = foldReceipt(streams, { final: true, agentName: cfg.agentName, narration: cfg.narration });
        const dir = resolve(process.cwd(), cfg.dir);
        await mkdir(dir, { recursive: true });
        const base = containedPath(dir, ctx.session.id);
        const files: Array<[string, string]> = [
          [`${base}.html`, renderReceiptHtml(receipt, { timeZone: cfg.timeZone })],
          [`${base}.txt`, renderTranscript(receipt, { timeZone: cfg.timeZone })],
          [`${base}.json`, JSON.stringify(receipt, null, 2)],
        ];
        for (const [path, body] of files) {
          await writeFile(`${path}.tmp`, body, "utf8");
          await rename(`${path}.tmp`, path);
        }
        console.info(`[run-receipts] ${receipt.totals.events} events → ${base}.html`);
      } catch (err) {
        // A receipt must never break the agent's run.
        console.warn(`[run-receipts] could not write receipt: ${(err as Error)?.message ?? err}`);
      }
    },
  },
});
