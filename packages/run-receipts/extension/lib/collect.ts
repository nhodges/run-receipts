import type { SessionStream } from "./types.ts";

const SESSION_ID = /^[A-Za-z0-9_-]{6,128}$/;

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
  // A child id comes from stream data; ids that aren't plain session ids are never followed or written to disk.
  return facts.filter((f) => f?.type === "child.opened" && typeof f.data?.sessionId === "string" && SESSION_ID.test(f.data.sessionId)).map((f) => f.data.sessionId);
}

/** True when the session was opened by another session (a sub-agent). Reads only up to its session.started fact. */
export async function isSubSession(open: OpenStream, sessionId: string): Promise<boolean> {
  try {
    for await (const rec of open(sessionId)) {
      const r = rec as any;
      const facts: any[] = Array.isArray(r?.facts) ? r.facts : r?.type ? [r] : [];
      for (const f of facts) if (f?.type === "session.started") return Boolean(f.data?.parent?.sessionId);
    }
  } catch {
    // unreadable: let the live feed report it
  }
  return false;
}
