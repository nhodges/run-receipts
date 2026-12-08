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

export type SessionKind = "root" | "sub" | "missing" | "error";

const notFound = (err: unknown) => {
  const e = err as any;
  return e?.status === 404 || e?.statusCode === 404 || e?.code === "ENOENT" || /not[ _-]?found|no such session|unknown session|no host .* holds session/i.test(`${e?.name ?? ""} ${e?.message ?? e}`);
};

/**
 * What a session id is: a root run, a sub-agent session (opened by another session), missing (eve has no such
 * session) or unreadable right now. Reads only up to the session.started fact.
 */
export async function probeSession(open: OpenStream, sessionId: string): Promise<SessionKind> {
  let records = 0;
  try {
    for await (const rec of open(sessionId)) {
      records++;
      const r = rec as any;
      const facts: any[] = Array.isArray(r?.facts) ? r.facts : r?.type ? [r] : [];
      for (const f of facts) if (f?.type === "session.started") return f.data?.parent?.sessionId ? "sub" : "root";
    }
  } catch (err) {
    return notFound(err) ? "missing" : "error";
  }
  return records === 0 ? "missing" : "root";
}

/** True when the session was opened by another session (a sub-agent). */
export async function isSubSession(open: OpenStream, sessionId: string): Promise<boolean> {
  return (await probeSession(open, sessionId)) === "sub";
}

/** The refusal (HTTP status and message) a route sends for a session that can't be shown as a root run; undefined when it can. */
export function refusal(kind: SessionKind): { status: number; body: string } | undefined {
  if (kind === "sub") return { status: 404, body: "Open the run's root session; sub-agent sessions are shown inside it." };
  if (kind === "missing") return { status: 404, body: "Session not found. Check the session id in the live view URL." };
  if (kind === "error") return { status: 502, body: "Could not read this session from eve right now. Try again." };
  return undefined;
}
