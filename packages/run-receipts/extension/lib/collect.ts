import type { SessionStream } from "./types.ts";

export type OpenStream = (sessionId: string) => AsyncIterable<unknown>;

/**
 * Read a session and every sub-agent session it opened (recursively), to the recorded tail.
 * `open` is `sessions.attach(id).stream({ follow: false })` in process, or an HTTP reader.
 */
export async function collectSessions(rootId: string, open: OpenStream, limit = 64): Promise<SessionStream[]> {
  const out: SessionStream[] = [];
  const seen = new Set<string>();
  const queue = [rootId];
  while (queue.length && out.length < limit) {
    const id = queue.shift()!;
    if (seen.has(id)) continue;
    seen.add(id);
    const records: unknown[] = [];
    try {
      for await (const rec of open(id)) {
        records.push(rec);
        for (const child of childIds(rec)) if (!seen.has(child)) queue.push(child);
      }
    } catch (err) {
      if (id === rootId) throw err;
      // A child we can't read stays an open lane ("No return recorded" if it never merged).
    }
    out.push({ sessionId: id, records });
  }
  return out;
}

export function childIds(rec: unknown): string[] {
  const r = rec as any;
  const facts: any[] = Array.isArray(r?.facts) ? r.facts : r?.type ? [r] : [];
  return facts.filter((f) => f?.type === "child.opened" && typeof f.data?.sessionId === "string").map((f) => f.data.sessionId);
}
