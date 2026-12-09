import type { Agent, Chip, Entry, Fact, FoldOptions, Lane, Receipt, SessionStream, Totals } from "./types.ts";
import { lineDiff, splitLines } from "./diff.ts";
import { redact as redactText, safeLink } from "./redact.ts";

export const PHASES = ["Plan", "Build", "Test"] as const;
const PHASE_RANK: Record<string, number> = { Plan: 0, Build: 1, Test: 2 };

const TEST_COMMAND =
  /(^|[\s;&|(])((npm|pnpm|yarn|bun)\s+(run\s+)?test\b|node\s+--test\b|(npx\s+|pnpm\s+exec\s+)?(vitest|jest|mocha|ava|playwright\s+test)\b|pytest\b|python\s+-m\s+(pytest|unittest)\b|go\s+test\b|cargo\s+test\b|rspec\b|phpunit\b|deno\s+test\b|bun\s+test\b|make\s+test\b)/;

/** Flatten NDJSON records of one session into facts, keeping stream positions. */
export function factsOf(stream: SessionStream): Fact[] {
  const out: Fact[] = [];
  let line = 0;
  // Raw wire lines carry no position. A replay (reconnect, re-fetch) repeats them exactly, so key them by content.
  const rawSeen = new Set<string>();
  for (const rec of stream.records) {
    if (!rec || typeof rec !== "object") continue;
    const r = rec as any;
    // Records read through eve's typed readers are single events with meta.position.
    if (typeof r.type === "string" && r.meta?.position) {
      out.push({
        type: r.type,
        scope: r.scope ?? null,
        data: r.data ?? {},
        at: r.meta.at ?? "",
        sessionId: stream.sessionId,
        line: r.meta.position.line,
        index: r.meta.position.index,
      });
      continue;
    }
    if (!Array.isArray(r.facts)) continue; // progress, heartbeat, transport records
    const rawKey = JSON.stringify([r.at, r.facts]);
    if (rawSeen.has(rawKey)) continue;
    rawSeen.add(rawKey);
    r.facts.forEach((f: any, index: number) => {
      if (f && typeof f.type === "string") {
        out.push({ type: f.type, scope: f.scope ?? null, data: f.data ?? {}, at: String(r.at ?? ""), sessionId: stream.sessionId, line, index });
      }
    });
    line++;
  }
  // Dedupe by position (reconnects can replay lines) and keep stream order.
  const seen = new Set<string>();
  return out
    .filter((f) => {
      const k = `${f.line}:${f.index}`;
      if (seen.has(k)) return false;
      seen.add(k);
      return true;
    })
    .sort((a, b) => a.line - b.line || a.index - b.index);
}

interface Pending {
  entry: Entry;
  name: string;
  kind: string;
  input: any;
  session: string;
}

interface Draft extends Entry {
  _t: number;
  _rank: number;
  _session: number;
  _seq: number;
  _phaseHint?: string;
  _explicitPhase?: string;
  _testOk?: boolean;
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);
const displayName = (s: string) => cap(String(s).replace(/[_-]+/g, " ").replace(/\s+/g, " ").trim());
const basename = (p: string) => p.split("/").filter(Boolean).pop() ?? p;
const relPath = (p: string) => String(p).replace(/^\/workspace\//, "");
const trunc = (s: string, n: number) => (s.length > n ? s.slice(0, n - 1).trimEnd() + "…" : s);
const ms = (at: string) => {
  const t = Date.parse(at);
  return Number.isFinite(t) ? t : 0;
};

function textOf(value: unknown): string {
  if (value == null) return "";
  if (typeof value === "string") return value;
  if (Array.isArray(value)) return value.map(textOf).filter(Boolean).join("\n");
  if (typeof value === "object") {
    const v = value as any;
    if (typeof v.text === "string") return v.text;
    if (typeof v.message === "string") return v.message;
    try {
      return JSON.stringify(value);
    } catch {
      return "";
    }
  }
  return String(value);
}

const PR_URL = /https:\/\/github\.com\/([\w.-]+)\/([\w.-]+)\/pull\/(\d+)/;

export interface TestSummary {
  failed?: number;
  passed?: number;
  total?: number;
}

/** Read a test runner's summary out of its output. Only returns counts the output states. */
export function parseTestSummary(out: string): TestSummary | undefined {
  let m = /(\d+) of (\d+) (?:tests? )?failed/i.exec(out);
  if (m) return { failed: +m[1]!, total: +m[2]! };
  // node --test (TAP): "# tests 12" ... "# pass 8" ... "# fail 4"
  const tTests = /^#\s*tests\s+(\d+)/im.exec(out);
  const tFail = /^#\s*fail\s+(\d+)/im.exec(out);
  const tPass = /^#\s*pass\s+(\d+)/im.exec(out);
  if (tFail || tPass) return { failed: tFail ? +tFail[1]! : 0, passed: tPass ? +tPass[1]! : undefined, total: tTests ? +tTests[1]! : undefined };
  // node --test (spec reporter): "ℹ tests 12" "ℹ fail 4"
  const sTests = /ℹ\s*tests\s+(\d+)/i.exec(out);
  const sFail = /ℹ\s*fail\s+(\d+)/i.exec(out);
  const sPass = /ℹ\s*pass\s+(\d+)/i.exec(out);
  if (sFail || sPass) return { failed: sFail ? +sFail[1]! : 0, passed: sPass ? +sPass[1]! : undefined, total: sTests ? +sTests[1]! : undefined };
  // jest: "Tests:       4 failed, 8 passed, 12 total"
  m = /Tests:\s+(?:(\d+) failed,?\s*)?(?:\d+ skipped,?\s*)?(?:(\d+) passed,?\s*)?(\d+) total/i.exec(out);
  if (m) return { failed: m[1] ? +m[1] : 0, passed: m[2] ? +m[2] : undefined, total: +m[3]! };
  // vitest: "Tests  4 failed | 8 passed (12)"
  m = /Tests\s+(?:(\d+) failed)?\s*\|?\s*(?:(\d+) passed)?\s*\((\d+)\)/i.exec(out);
  if (m && (m[1] || m[2])) return { failed: m[1] ? +m[1] : 0, passed: m[2] ? +m[2] : undefined, total: +m[3]! };
  // pytest: "4 failed, 8 passed in 0.12s"
  m = /(?:(\d+) failed)(?:,\s*(\d+) passed)?/i.exec(out);
  if (m) return { failed: +m[1]!, passed: m[2] ? +m[2] : undefined, total: m[2] ? +m[1]! + +m[2] : undefined };
  m = /(\d+) passed(?: in [\d.]+s)?/i.exec(out);
  if (m) return { failed: 0, passed: +m[1]!, total: +m[1]! };
  return undefined;
}

/**
 * Fold one root session (plus any sub-agent child sessions) into a receipt.
 * Pure and deterministic: the same streams always give the same receipt.
 */
export function foldReceipt(streams: SessionStream[], options: FoldOptions = {}): Receipt {
  const useNarration = options.narration !== false;
  const R = options.redact === false ? (s: string) => s : redactText;

  const factsBySession = new Map<string, Fact[]>();
  for (const s of streams) factsBySession.set(s.sessionId, [...(factsBySession.get(s.sessionId) ?? []), ...factsOf(s)]);
  stretchTimes(factsBySession, options.timeScale);

  // Find the root: a session whose session.started has no parent, else the first stream.
  const parentOf = new Map<string, { sessionId: string; callId: string }>();
  const agentNameOf = new Map<string, string>();
  let eveVersion: string | undefined;
  for (const [sid, facts] of factsBySession) {
    for (const f of facts) {
      if (f.type === "session.started") {
        if (f.data?.parent?.sessionId) parentOf.set(sid, { sessionId: f.data.parent.sessionId, callId: f.data.parent.callId });
        if (f.data?.runtime?.agentName) agentNameOf.set(sid, f.data.runtime.agentName);
        eveVersion ??= f.data?.runtime?.eveVersion;
      }
      if (f.type === "child.opened" && typeof f.data?.sessionId === "string" && /^[A-Za-z0-9_-]{6,128}$/.test(f.data.sessionId) && f.data?.owner?.callId) {
        if (!parentOf.has(f.data.sessionId)) parentOf.set(f.data.sessionId, { sessionId: sid, callId: f.data.owner.callId });
        if (f.data.name && !agentNameOf.has(f.data.sessionId)) agentNameOf.set(f.data.sessionId, f.data.name);
      }
    }
  }
  const sessionIds = [...factsBySession.keys()];
  const rootId = sessionIds.find((s) => !parentOf.has(s)) ?? streams[0]?.sessionId ?? "";
  const sessionRank = new Map<string, number>();
  // Rank sessions depth-first from the root so ties sort parent before child.
  const visit = (sid: string) => {
    if (sessionRank.has(sid)) return;
    sessionRank.set(sid, sessionRank.size);
    for (const [child, p] of parentOf) if (p.sessionId === sid) visit(child);
  };
  visit(rootId);
  for (const s of sessionIds) visit(s);

  // Agents and lanes.
  const agents: Agent[] = [];
  const agentIdOf = new Map<string, string>();
  const ensureAgent = (sid: string): string => {
    const existing = agentIdOf.get(sid);
    if (existing) return existing;
    const raw = R(sid === rootId ? options.agentName ?? agentNameOf.get(sid) ?? "Agent" : agentNameOf.get(sid) ?? "Sub-agent");
    const name = displayName(raw);
    let id = raw.toLowerCase().replace(/[^a-z0-9]+/g, "-") || "agent";
    let n = 2;
    while (agents.some((a) => a.id === id) && agentIdOf.get(sid) !== id) id = `${id.replace(/-\d+$/, "")}-${n++}`;
    agents.push({ id, name, color: agents.length });
    agentIdOf.set(sid, id);
    return id;
  };
  ensureAgent(rootId);
  const laneOf = (sid: string) => (sid === rootId ? "main" : sid);

  const drafts: Draft[] = [];
  const lanes = new Map<string, Lane>();
  const forkEntryOfCall = new Map<string, Draft>(); // `${session}:${callId}` -> fork row
  const childOfCall = new Map<string, string>(); // `${session}:${callId}` -> child session
  for (const [child, p] of parentOf) childOfCall.set(`${p.sessionId}:${p.callId}`, child);

  let task = "";
  let working = false;
  let outcome: string | undefined;
  let startedAt: string | undefined;
  let endedAt: string | undefined;
  const totals: Totals = { events: 0, failed: 0, warnings: 0, added: 0, removed: 0, files: [], durationMs: 0, inputTokens: 0, outputTokens: 0, models: [], subagents: 0 };
  let cost = 0;
  let hasCost = false;
  const files = new Set<string>();
  const changed = new Set<string>();
  const models = new Set<string>();

  for (const sid of [...sessionRank.keys()]) {
    const facts = factsBySession.get(sid) ?? [];
    const agent = ensureAgent(sid);
    const lane = laneOf(sid);
    const sessionModels = new Set<string>();
    const sRank = sessionRank.get(sid) ?? 0;
    const pending = new Map<string, Pending>();
    const known = new Map<string, string>(); // path -> full content we have seen
    let seq = 0;
    let pendingQuote: { text: string; runId?: string } | undefined;
    let openTurns = 0;
    let turnCount = 0;
    const forkByRun = new Map<string, Draft>();

    const push = (e: Omit<Draft, "_t" | "_rank" | "_session" | "_seq" | "lane" | "agent" | "phase"> & Partial<Draft>, rank = 1): Draft => {
      const d: Draft = { lane, agent, phase: "Plan", ...e, _t: ms(e.at), _rank: rank, _session: sRank, _seq: seq++ } as Draft;
      drafts.push(d);
      return d;
    };
    const takeQuote = (runId?: string): string | undefined => {
      if (!pendingQuote) return undefined;
      if (pendingQuote.runId && runId && pendingQuote.runId !== runId) {
        pendingQuote = undefined;
        return undefined;
      }
      const q = pendingQuote.text;
      pendingQuote = undefined;
      return q;
    };

    for (const f of facts) {
      const d = f.data ?? {};
      if (sid === rootId) {
        if (!startedAt && f.at) startedAt = f.at;
        if (f.at) endedAt = f.at;
      }
      switch (f.type) {
        case "delivery.consumed": {
          const text = R(textOf((d.parts ?? []).filter((p: any) => p?.kind === "text").map((p: any) => p.text)));
          if (sid === rootId && !task) task = trunc(text.replace(/\s+/g, " ").trim(), 140);
          else if (sid === rootId && text) {
            push({ id: `${sid}:msg:${f.line}`, kind: "message", action: "got a new message", chips: [], quote: trunc(text, 280), status: "done", at: f.at });
          }
          if (sid !== rootId) {
            const l = lanes.get(lane);
            if (l && !l.task) l.task = trunc(text.replace(/\s+/g, " ").trim(), 140);
          }
          break;
        }
        case "turn.started":
          openTurns++;
          turnCount++;
          break;
        case "turn.settled":
          openTurns = Math.max(0, openTurns - 1);
          if (sid === rootId) outcome = d.outcome;
          if (d.outcome && d.outcome !== "completed") {
            const failed = d.outcome === "failed";
            push({
              id: `${sid}:turn:${d.turnId ?? f.line}`,
              kind: "error",
              action: failed ? "stopped: the turn failed" : `stopped: the turn was ${d.outcome}`,
              chips: [],
              badge: { text: String(d.outcome), tone: failed ? "fail" : "warn" },
              detail: d.error ? R(textOf(d.error.message ?? d.error)) : undefined,
              status: failed ? "failed" : "warning",
              at: f.at,
            }, 2);
          }
          break;
        case "model.started":
          if (d.modelId) {
            const model = R(String(d.modelId));
            models.add(model);
            sessionModels.add(model);
          }
          break;
        case "usage.recorded": {
          const child = d.owner?.callId && childOfCall.get(`${sid}:${d.owner.callId}`);
          // A child with its own stream supplies this usage. An unreadable child can have an empty stream.
          if (child && factsBySession.get(child)?.length) break;
          const u = d.usage ?? {};
          totals.inputTokens += Number(u.inputTokens ?? 0) || 0;
          totals.outputTokens += Number(u.outputTokens ?? 0) || 0;
          if (typeof d.costUsd === "number" || typeof u.costUsd === "number") {
            hasCost = true;
            cost += Number(d.costUsd ?? u.costUsd) || 0;
          }
          break;
        }
        case "content.completed": {
          if (d.kind !== "text") break;
          const text = R(String(d.value ?? "")).trim();
          if (!text) break;
          if (d.phase === "narration") {
            if (useNarration) pendingQuote = { text: trunc(text, 280), runId: d.runId ?? (f.scope as any)?.runId };
          } else if (d.phase === "reply" && sid === rootId) {
            // Keep only the latest reply of the turn; replace an earlier one (eve can retry a run).
            const turnId = (f.scope as any)?.turnId ?? "turn";
            const id = `${sid}:reply:${turnId}`;
            const prev = drafts.findIndex((x) => x.id === id);
            if (prev >= 0) drafts.splice(prev, 1);
            push({ id, kind: "done", action: "wrapped up", chips: [], quote: trunc(text, 360), status: "done", at: f.at }, 3);
          }
          break;
        }
        case "interaction.opened": {
          const req = d.request ?? d;
          const title = R(String(req.title ?? req.question ?? req.prompt ?? d.kind ?? "Needs an answer"));
          push({ id: `${sid}:ask:${d.interactionId ?? d.requestId ?? f.line}`, kind: "ask", action: d.kind === "approval" ? "asked for approval" : "asked a question", chips: [], quote: trunc(title, 280), status: "running", at: f.at });
          break;
        }
        case "interaction.settled": {
          const id = `${sid}:ask:${d.interactionId ?? d.requestId ?? ""}`;
          const e = drafts.find((x) => x.id === id) ?? [...drafts].reverse().find((x) => x.kind === "ask" && x.status === "running" && x.lane === lane);
          if (e) {
            const o = R(String(d.outcome ?? d.answer ?? "answered"));
            e.status = /denied|rejected|declined|cancel/i.test(o) ? "warning" : "done";
            e.badge = { text: cap(o.replace(/[_-]/g, " ")), tone: e.status === "warning" ? "warn" : "ok" };
            e.endedAt = f.at;
          }
          break;
        }
        case "call.requested": {
          const capb = d.capability ?? {};
          if (capb.hidden || capb.kind === "control") break;
          const name = String(capb.name ?? d.name ?? "tool");
          const input = d.input ?? {};
          const callId = String(d.callId);
          const runId = d.owner?.runId ?? (f.scope as any)?.runId;
          if (capb.kind === "agent") {
            // Parallel delegations from one model step share one fork row.
            const key = String(runId ?? callId);
            let fork = forkByRun.get(key);
            const agentChip: Chip = { kind: "agent", label: displayName(name), title: trunc(R(textOf(input.message ?? input)), 200) };
            if (!fork) {
              const q = takeQuote(runId);
              fork = push({ id: `${sid}:fork:${callId}`, kind: "fork", action: "", chips: [], status: "done", at: f.at, forks: [], quote: q, quoteStyle: q ? "aside" : undefined }, 1);
              forkByRun.set(key, fork);
            }
            fork.chips.push(agentChip);
            const n = fork.chips.length;
            fork.action = n === 1 ? "handed work to" : n === 2 ? "split the work between" : `split the work across ${n} sub-agents:`;
            forkEntryOfCall.set(`${sid}:${callId}`, fork);
            pending.set(callId, { entry: fork, name, kind: "agent", input, session: sid });
            const child = childOfCall.get(`${sid}:${callId}`);
            if (child) {
              const childAgent = ensureAgent(child);
              agentChip.agent = childAgent;
              fork.forks!.push(child);
              lanes.set(child, { id: child, agent: childAgent, parent: lane, forkEntry: fork.id, returned: false, task: undefined });
            }
            break;
          }
          const entry = describeCall(name, capb, input, R);
          const q = takeQuote(runId);
          const e = push({ id: `${sid}:call:${callId}`, ...entry, status: "running", at: f.at, quote: q, quoteStyle: q ? "aside" : undefined });
          e._phaseHint = entry._phaseHint;
          pending.set(callId, { entry: e, name, kind: String(capb.kind ?? "tool"), input, session: sid });
          // A read counts as soon as it is requested. An edit counts only once it went through (below), so a
          // failed or denied edit shows up in neither "changed" nor "only read".
          if (entry.kind !== "edit" && entry.chips[0]?.kind === "file" && entry.chips[0].title) files.add(entry.chips[0].title);
          break;
        }
        case "call.started": {
          const p = pending.get(String(d.callId));
          if (p && p.kind !== "agent") p.entry.status = "running";
          break;
        }
        case "call.settled": {
          const callId = String(d.callId);
          const p = pending.get(callId);
          if (!p) break;
          pending.delete(callId);
          const outcomeOk = d.outcome === "completed" || d.outcome === undefined;
          if (p.kind === "agent") {
            const child = childOfCall.get(`${sid}:${callId}`);
            const label = displayName(p.name);
            const failedTxt = d.error ? R(textOf(d.error.message ?? d.error)) : "";
            const m = push({
              id: `${sid}:merge:${callId}`,
              kind: "merge",
              action: outcomeOk ? "got the result from" : "got no result from",
              chips: [{ kind: "agent", label, agent: child ? agentIdOf.get(child) : undefined }],
              quote: outcomeOk ? trunc(R(textOf(d.output)).trim(), 240) || undefined : undefined,
              quoteStyle: "aside",
              status: outcomeOk ? "done" : d.outcome === "failed" || d.outcome === "error" ? "failed" : "warning",
              badge: outcomeOk ? undefined : { text: String(d.outcome ?? "failed"), tone: d.outcome === "failed" || d.outcome === "error" ? "fail" : "warn" },
              detail: failedTxt || undefined,
              at: f.at,
              merges: child ? [child] : [],
            }, 2);
            if (child) {
              const l = lanes.get(child);
              if (l) {
                l.returned = true;
                l.mergeEntry = m.id;
              }
            }
            break;
          }
          settleCall(p, d, f.at, known, R);
          // Only an edit that went through counts as a changed file.
          if (p.entry.kind === "edit" && p.entry.status === "done" && p.entry.chips[0]?.kind === "file" && p.entry.chips[0].title) {
            changed.add(p.entry.chips[0].title);
            files.add(p.entry.chips[0].title);
          }
          break;
        }
        default:
          break;
      }
    }
    // A settled root turn means the run is over, even if a sub-agent never answered (its lane shows "No return recorded").
    if (sessionModels.size) agents.find((a) => a.id === agent)!.models = [...sessionModels].sort();
    if (sid === rootId) working = openTurns > 0 || (pending.size > 0 && outcome === undefined);
    void turnCount;
    // Narration left over at the end of a lane becomes its own note.
    if (pendingQuote && facts.length) {
      const last = facts[facts.length - 1]!;
      push({ id: `${sid}:note:end`, kind: "note", action: "left a note", chips: [], quote: pendingQuote.text, status: "done", at: last.at }, 1);
      pendingQuote = undefined;
    }
  }

  if (options.final) working = false;

  // ---- ordering: by time, with fork -> child rows -> merge constraints ----
  const byId = new Map(drafts.map((d) => [d.id, d]));
  for (const l of lanes.values()) {
    const fork = l.forkEntry ? byId.get(l.forkEntry) : undefined;
    const childRows = drafts.filter((d) => d.lane === l.id);
    if (fork) for (const c of childRows) if (c._t < fork._t) c._t = fork._t;
    const merge = l.mergeEntry ? byId.get(l.mergeEntry) : undefined;
    if (merge && childRows.length) {
      const lastChild = Math.max(...childRows.map((c) => c._t));
      if (merge._t < lastChild) merge._t = lastChild;
    }
  }
  drafts.sort((a, b) => a._t - b._t || a._rank - b._rank || a._session - b._session || a._seq - b._seq);
  // Keep every lane row between its fork and its merge, even with coarse clocks.
  for (const l of lanes.values()) {
    if (!l.mergeEntry) continue;
    const mi = drafts.findIndex((d) => d.id === l.mergeEntry);
    const late = drafts.filter((d, i) => d.lane === l.id && i > mi);
    if (late.length) {
      const rest = drafts.filter((d) => !late.includes(d));
      const at = rest.findIndex((d) => d.id === l.mergeEntry);
      rest.splice(at, 0, ...late);
      drafts.splice(0, drafts.length, ...rest);
    }
  }

  // Sub-agents of one hand-off that come back together share one merge row, mirroring the shared fork row.
  for (let i = 1; i < drafts.length; i++) {
    const a = drafts[i - 1]!;
    const b = drafts[i]!;
    if (a.kind !== "merge" || b.kind !== "merge" || a.status !== "done" || b.status !== "done") continue;
    const forkOf = (d: Draft) => lanes.get(d.merges?.[0] ?? "")?.forkEntry;
    if (!forkOf(a) || forkOf(a) !== forkOf(b)) continue;
    a.chips.push(...b.chips);
    a.merges = [...(a.merges ?? []), ...(b.merges ?? [])];
    a.quote = [a.quote, b.quote].filter(Boolean).join("\n") || undefined;
    a.action = "got the results from";
    for (const id of b.merges ?? []) {
      const l = lanes.get(id);
      if (l) l.mergeEntry = a.id;
    }
    drafts.splice(i, 1);
    i--;
  }

  // Unreturned lanes: a closing marker row in the lane.
  for (const l of lanes.values()) {
    if (l.returned) continue;
    const rows = drafts.filter((d) => d.lane === l.id);
    const lastAt = rows.length ? rows[rows.length - 1]!.at : byId.get(l.forkEntry ?? "")?.at ?? "";
    if (!working) {
      drafts.push({ id: `${l.id}:open`, kind: "open", agent: l.agent, lane: l.id, action: "No return recorded", chips: [], status: "warning", at: lastAt, phase: "Plan", _t: Number.MAX_SAFE_INTEGER, _rank: 4, _session: 0, _seq: 0 });
    }
  }

  // ---- phases: monotone Plan -> Build -> Test unless an explicit phase tool says otherwise ----
  let phase = "Plan";
  let explicit = false; // once the agent names a phase, it owns phase changes from then on
  for (const d of drafts) {
    if (d._explicitPhase) {
      phase = d._explicitPhase;
      explicit = true;
    } else if (!explicit) {
      const hint = d._phaseHint ?? (d.kind === "fork" || d.kind === "merge" || d.kind === "edit" ? "Build" : d.kind === "test" ? "Test" : undefined);
      if (hint && (PHASE_RANK[hint] ?? -1) > (PHASE_RANK[phase] ?? -1)) phase = hint;
    }
    d.phase = phase;
  }

  // Drop phase-marker rows (they only steer grouping) and strip private fields.
  const entries: Entry[] = drafts
    .filter((d) => !(d._explicitPhase && d.kind === "tool"))
    .map(({ _t, _rank, _session, _seq, _phaseHint, _explicitPhase, _testOk, ...e }) => e);

  for (const e of entries) {
    e.phase = e.phase ? R(e.phase) : e.phase;
    for (const c of e.chips) {
      c.label = R(c.label);
      if (c.title) c.title = R(c.title);
      if (c.href && options.redact !== false) {
        const href = safeLink(c.href);
        if (href) c.href = href;
        else delete c.href;
      }
    }
  }
  for (const e of entries) {
    if (e.kind === "open") continue;
    totals.events++;
    if (e.status === "failed") totals.failed++;
    if (e.status === "warning") totals.warnings++;
    if (e.diff) {
      totals.added += e.diff.added;
      totals.removed += e.diff.removed;
    }
  }
  totals.files = [...new Set([...files].map(R))].sort();
  totals.filesChanged = [...new Set([...changed].map(R))].sort();
  totals.models = [...models].sort();
  totals.subagents = lanes.size;
  totals.durationMs = startedAt && endedAt ? Math.max(0, ms(endedAt) - ms(startedAt)) : 0;
  if (hasCost) totals.costUsd = Math.round(cost * 1e6) / 1e6;

  return {
    version: 1,
    title: "Activity",
    task,
    sessionId: rootId,
    eveVersion,
    working,
    outcome,
    startedAt,
    endedAt,
    agents,
    lanes: [...lanes.values()].sort((a, b) => (sessionRank.get(a.id) ?? 0) - (sessionRank.get(b.id) ?? 0)),
    entries,
    totals,
  };
}

/** Stretch every fact's time away from the run's first event (FoldOptions.timeScale). */
function stretchTimes(bySession: Map<string, Fact[]>, scale: number | undefined): void {
  if (!scale || scale === 1 || !Number.isFinite(scale) || scale < 0) return;
  let t0 = Infinity;
  for (const facts of bySession.values()) for (const f of facts) if (ms(f.at)) t0 = Math.min(t0, ms(f.at));
  if (!Number.isFinite(t0)) return;
  for (const facts of bySession.values()) for (const f of facts) if (ms(f.at)) f.at = new Date(t0 + (ms(f.at) - t0) * scale).toISOString();
}

type Described = Pick<Entry, "kind" | "action" | "chips" | "detail"> & { _phaseHint?: string };

function fileChip(path: unknown): Chip[] {
  if (typeof path !== "string" || !path) return [];
  const rel = relPath(path);
  return [{ kind: "file", label: basename(rel), title: rel }];
}

/** Turn a requested call into a row. Unknown tools fall back to eve's own label. */
export function describeCall(name: string, capb: any, input: any, R: (s: string) => string = (s) => s): Described {
  const short = name.includes("__") ? name.split("__").pop()! : name;
  const path = input?.filePath ?? input?.path ?? input?.file;
  switch (short) {
    case "read_file":
      return { kind: "read", action: "read", chips: fileChip(path), _phaseHint: "Plan" };
    case "write_file":
      return { kind: "edit", action: "wrote", chips: fileChip(path), _phaseHint: "Build" };
    case "edit_file":
      return { kind: "edit", action: "edited", chips: fileChip(path), _phaseHint: "Build" };
    case "glob":
      return { kind: "search", action: "listed files matching", chips: [{ kind: "query", label: trunc(R(String(input?.pattern ?? "*")), 40) }], _phaseHint: "Plan" };
    case "grep":
      return { kind: "search", action: "searched the code for", chips: [{ kind: "query", label: trunc(R(String(input?.pattern ?? input?.query ?? "")), 40) }], _phaseHint: "Plan" };
    case "web_search":
      return { kind: "search", action: "searched the web for", chips: [{ kind: "query", label: trunc(R(String(input?.query ?? "")), 48) }], _phaseHint: "Plan" };
    case "web_fetch": {
      let host = String(input?.url ?? "");
      try {
        host = new URL(host).host;
      } catch {}
      const href = safeLink(String(input?.url ?? ""));
      return { kind: "read", action: "fetched", chips: [{ kind: "link", label: R(host) || "a page", href, title: href }], _phaseHint: "Plan" };
    }
    case "bash": {
      const cmd = R(String(input?.command ?? ""));
      const isTest = TEST_COMMAND.test(cmd);
      return {
        kind: isTest ? "test" : "tool",
        action: isTest ? "ran the tests" : "ran",
        chips: [{ kind: "cmd", label: trunc(cmd.split("\n")[0]!, 56), title: trunc(cmd, 400) }],
        detail: trunc(cmd, 400),
        _phaseHint: isTest ? "Test" : undefined,
      };
    }
    case "note":
      // Run Receipts' own note tool (mounted as <mount>__note); confirmed by its output marker on settle.
      if (name.includes("__") && typeof input?.text === "string") return { kind: "note", action: "left a note", chips: [] };
      break;
    case "phase":
      if (name.includes("__") && typeof input?.phase === "string") return { kind: "tool", action: "moved on", chips: [], _phaseHint: undefined };
      break;
  }
  if (capb?.kind === "skill") return { kind: "tool", action: "used the skill", chips: [{ kind: "tool", label: name }] };
  const label = typeof capb?.label === "string" && capb.label !== name ? R(capb.label) : undefined;
  const pretty = name.replace(/__/g, " · ");
  return { kind: "tool", action: "used", chips: [{ kind: "tool", label: trunc(pretty, 40), title: label }], detail: label };
}

/** The file a file tool targets, under any of the input names the tools use. */
const OPENS_PR = /(^|[_-])(open|create|new|submit|make)[_-]?(pr|pull[_-]?request)s?($|[_-])/i;

function pathOf(input: any): string | undefined {
  const v = input?.filePath ?? input?.path ?? input?.file;
  return typeof v === "string" ? v : undefined;
}

function settleCall(p: Pending, d: any, at: string, known: Map<string, string>, R: (s: string) => string) {
  const e = p.entry as Draft;
  e.endedAt = at;
  const ok = d.outcome === "completed" || d.outcome === undefined;
  const out = d.output ?? {};
  const short = p.name.includes("__") ? p.name.split("__").pop()! : p.name;

  // Run Receipts' own tools mark their output so we never confuse them with an app's "note" tool.
  if (ok && out && typeof out === "object" && out.runReceipts === "note") {
    e.kind = "note";
    e.action = "left a note";
    e.chips = [];
    e.quote = trunc(R(String(out.text ?? p.input?.text ?? "")), 360);
    e.quoteStyle = "note";
    e.status = "done";
    return;
  }
  if (ok && out && typeof out === "object" && out.runReceipts === "phase") {
    e._explicitPhase = String(out.phase ?? p.input?.phase ?? "Build");
    e.status = "done";
    return;
  }

  if ((short === "note" || short === "phase") && (e.action === "left a note" || e.action === "moved on")) {
    // Looked like one of our tools but its output has no marker: it's the app's own tool.
    e.kind = "tool";
    e.action = "used";
    e.chips = [{ kind: "tool", label: trunc(p.name.replace(/__/g, " · "), 40) }];
  }

  if (!ok) {
    // A failed or cancelled write may still have changed files: drop pre-images rather than guess later diffs.
    if (short === "bash") known.clear();
    else if (short === "write_file" || short === "edit_file") {
      const p0 = pathOf(p.input);
      if (p0) known.delete(relPath(String(p0)));
    }
    const failed = d.outcome === "failed" || d.outcome === "error";
    e.status = failed ? "failed" : "warning";
    e.badge = { text: failed ? "failed" : String(d.outcome), tone: failed ? "fail" : "warn" };
    const msg = d.error ? R(textOf(d.error.message ?? d.error)) : "";
    if (msg) e.detail = trunc(msg, 400);
    return;
  }

  e.status = "done";
  const path = pathOf(p.input);
  const key = path ? relPath(String(path)) : undefined;

  if (short === "read_file" && key && typeof out.content === "string" && out.truncated === false && p.input?.offset == null && p.input?.limit == null) {
    // read_file numbers its lines ("12: text"); strip that to keep the real content.
    const content = splitLines(out.content).map((l) => l.replace(/^\s*\d+: ?/, "")).join("\n");
    known.set(key, content + (content ? "\n" : ""));
  } else if (short === "write_file" && key) {
    const content = String(p.input?.content ?? "");
    if (out.existed === false) {
      e.action = "created";
      e.diff = { added: splitLines(content).length, removed: 0 };
    } else if (known.has(key)) {
      e.action = "rewrote";
      e.diff = lineDiff(known.get(key)!, content);
    } else {
      e.action = "rewrote";
    }
    known.set(key, content);
  } else if (short === "edit_file" && key) {
    // eve's edit_file takes { path, edits: [{ oldText, newText }] }; each oldText matches exactly once.
    const edits: Array<{ oldText: string; newText: string }> = Array.isArray(p.input?.edits)
      ? p.input.edits.map((x: any) => ({ oldText: String(x?.oldText ?? ""), newText: String(x?.newText ?? "") }))
      : p.input?.oldString !== undefined
        ? [{ oldText: String(p.input.oldString), newText: String(p.input.newString ?? "") }]
        : [];
    const reps = Number(out.replacements ?? edits.length);
    if (edits.length && reps === edits.length) {
      let added = 0;
      let removed = 0;
      let exact = true;
      for (const ed of edits) {
        const nl = (t: string) => (t.endsWith("\n") || t === "" ? t : t + "\n");
        const one = lineDiff(nl(ed.oldText), nl(ed.newText));
        if (!one) exact = false;
        else {
          added += one.added;
          removed += one.removed;
        }
      }
      if (exact) e.diff = { added, removed };
      let before = known.get(key);
      if (before !== undefined) {
        for (const ed of edits) before = before.replace(ed.oldText, () => ed.newText);
        known.set(key, before);
      }
    } else {
      known.delete(key);
    }
  } else if (short === "bash") {
    // A shell command may have written any file: forget pre-images so later rewrites don't get a guessed diff.
    known.clear();
    const exit = Number(out.exitCode ?? 0);
    const text = `${out.stdout ?? ""}\n${out.stderr ?? ""}`;
    const pr = PR_URL.exec(text);
    if (pr) e.chips.push({ kind: "pr", label: `PR #${pr[3]}`, href: pr[0], title: `${pr[1]}/${pr[2]}#${pr[3]}` });
    if (e.kind === "test") {
      const s = parseTestSummary(text);
      if (s && s.failed && s.failed > 0) {
        e.status = "failed";
        e.badge = { text: s.total ? `${s.failed} of ${s.total} failed` : `${s.failed} failed`, tone: "fail" };
        const failing = text.split("\n").filter((l) => /^\s*(not ok\b|✖ (?!failing tests)|FAIL\b|✗ )/.test(l)).map((l) => l.trim().replace(/\s*\(\d+(\.\d+)?ms\)$/, ""));
        if (failing.length) e.detail = trunc(R([...new Set(failing)].slice(0, 8).join("\n")), 600);
      } else if (exit !== 0) {
        e.status = "failed";
        e.badge = { text: `exit ${exit}`, tone: "fail" };
      } else if (s && s.passed) {
        e.badge = { text: `${s.passed} passed`, tone: "ok" };
        e._testOk = true;
      }
    } else if (exit !== 0) {
      e.status = "warning";
      e.badge = { text: `exit ${exit}`, tone: "warn" };
    }
  } else {
    // Any tool result that links a GitHub pull request gets a PR chip.
    const text = textOf(out);
    const pr = PR_URL.exec(text);
    if (pr) {
      // A tool can mark its result as a stand-in ({ stub: true }); the receipt says so instead of implying a real PR.
      const stub = out && typeof out === "object" && (out as any).stub === true;
      e.chips.push({ kind: "pr", label: `PR #${pr[3]}${stub ? " (stub)" : ""}`, href: pr[0], title: `${pr[1]}/${pr[2]}#${pr[3]}${stub ? " (stub)" : ""}` });
      // Only a tool whose name says it opens or creates pull requests "opened" one; anything else (get_pr, list_prs) just linked it.
      if (e.action === "used") e.action = OPENS_PR.test(short) ? "opened" : "linked";
      e.chips = e.chips.filter((c) => c.kind !== "tool");
    }
  }
}
