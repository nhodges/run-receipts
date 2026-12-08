// Server side of the live view. The browser never sees raw session data: the server follows the root
// session and the sub-agent sessions it opens, folds them (redacted, no raw tool output) and sends
// each changed receipt as one NDJSON line.
import { foldReceipt } from "./fold.ts";
import { childIds } from "./collect.ts";
import type { FoldOptions, Receipt } from "./types.ts";

/** Follow one session's event stream (eve: `sessions.attach(id).stream({ signal })`). */
export type FollowStream = (sessionId: string, signal: AbortSignal) => AsyncIterable<unknown>;

export interface LiveFeedOptions extends FoldOptions {
  /** Most sessions to follow (root + sub-agents). Default 64. */
  limit?: number;
  /** Quiet time before a new snapshot is folded. Default 60 ms. */
  debounceMs?: number;
  /** Reconnects per session after an early close or error. Default 20. */
  retries?: number;
}

export interface LiveSnapshot {
  receipt: Receipt;
  /** The root session's stream ended (eve's end marker). */
  ended: boolean;
}

/** Resolve when `arm` calls back or the signal aborts; the abort listener is removed either way. */
function until(signal: AbortSignal, arm: (done: () => void) => (() => void) | void): Promise<void> {
  return new Promise<void>((resolve) => {
    if (signal.aborted) return resolve();
    let disarm: (() => void) | void;
    const done = () => {
      signal.removeEventListener("abort", done);
      disarm?.();
      resolve();
    };
    signal.addEventListener("abort", done, { once: true });
    disarm = arm(done);
  });
}

const sleep = (ms: number, signal: AbortSignal) =>
  until(signal, (done) => {
    const t = setTimeout(done, ms);
    return () => clearTimeout(t);
  });

const recordKey = (r: any): string =>
  r?.meta?.position ? `p:${r.meta.position.line}:${r.meta.position.index}` : `r:${JSON.stringify(r)}`;

/** Snapshots of the receipt as the run progresses. Ends when every followed stream has ended or the signal aborts. */
export async function* liveReceipts(rootId: string, open: FollowStream, opts: LiveFeedOptions = {}, signal: AbortSignal = new AbortController().signal): AsyncGenerator<LiveSnapshot> {
  const limit = opts.limit ?? 64;
  const debounce = opts.debounceMs ?? 60;
  const retries = opts.retries ?? 20;
  const streams = new Map<string, { sessionId: string; records: unknown[]; keys: Set<string> }>();
  const ended = new Set<string>();
  const finished = new Set<string>();
  let dirty = false;
  let wake: (() => void) | undefined;
  const notify = () => {
    dirty = true;
    const w = wake;
    wake = undefined;
    w?.();
  };

  const follow = async (id: string) => {
    const s = { sessionId: id, records: [] as unknown[], keys: new Set<string>() };
    streams.set(id, s);
    for (let attempt = 0; attempt <= retries && !signal.aborted; attempt++) {
      try {
        // A reconnect replays from the start; records already seen are skipped by position or content.
        for await (const rec of open(id, signal)) {
          if ((rec as any)?.$eve === "stream.ended") {
            ended.add(id);
            continue;
          }
          const k = recordKey(rec);
          if (s.keys.has(k)) continue;
          s.keys.add(k);
          s.records.push(rec);
          for (const child of childIds(rec)) if (!streams.has(child) && streams.size < limit) void follow(child);
          notify();
        }
      } catch {
        // dropped connection or unreadable session: retry below
      }
      if (ended.has(id) || signal.aborted) break;
      await sleep(Math.min(8000, 250 * 2 ** attempt), signal);
    }
    finished.add(id);
    notify();
  };

  void follow(rootId);
  let last = "";
  while (!signal.aborted) {
    if (!dirty) await until(signal, (done) => { wake = done; return () => { if (wake === done) wake = undefined; }; });
    if (signal.aborted) break;
    await sleep(debounce, signal);
    dirty = false;
    const receipt = foldReceipt([...streams.values()].map(({ sessionId, records }) => ({ sessionId, records })), opts);
    const rootEnded = ended.has(rootId);
    if (rootEnded) receipt.working = false;
    // The end marker can arrive after the last change to the receipt; it still gets its own snapshot.
    const json = JSON.stringify({ receipt, ended: rootEnded });
    if (json !== last) {
      last = json;
      yield { receipt, ended: rootEnded };
    }
    if ([...streams.keys()].every((id) => finished.has(id))) break;
  }
}

/** Wrap snapshots as an NDJSON response body; cancelling the response stops following. */
export function snapshotBody(snapshots: AsyncGenerator<LiveSnapshot>, abort?: AbortController): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  return new ReadableStream<Uint8Array>({
    async pull(controller) {
      const next = await snapshots.next();
      if (next.done) controller.close();
      else controller.enqueue(encoder.encode(JSON.stringify(next.value) + "\n"));
    },
    async cancel() {
      abort?.abort();
      await snapshots.return(undefined);
    },
  });
}
