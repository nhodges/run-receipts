/** One eve stream event, flattened out of its NDJSON line, with where it came from. */
export interface Fact {
  type: string;
  scope?: Record<string, unknown> | null;
  data: any;
  /** ISO time of the stored line that holds the fact. */
  at: string;
  sessionId: string;
  line: number;
  index: number;
}

/** A session stream as read from `GET /eve/v1/session/:id/stream` or `sessions.attach(id).stream()`. */
export interface SessionStream {
  sessionId: string;
  /** Parsed NDJSON records, in stream order. Progress and transport records are ignored. */
  records: unknown[];
}

export type EntryKind =
  | "read"
  | "search"
  | "edit"
  | "tool"
  | "test"
  | "fork"
  | "merge"
  | "note"
  | "ask"
  | "message"
  | "done"
  | "error"
  | "open";

export type EntryStatus = "running" | "done" | "failed" | "warning";

export interface Chip {
  kind: "file" | "cmd" | "tool" | "pr" | "link" | "agent" | "query";
  label: string;
  title?: string;
  href?: string;
  /** For agent chips: the referenced agent id. */
  agent?: string;
}

export interface Badge {
  text: string;
  tone: "fail" | "warn" | "ok";
}

export interface Entry {
  /** Stable across re-folds of a growing stream: derived from session + call/part ids. */
  id: string;
  kind: EntryKind;
  agent: string;
  /** "main" or the child session id of a sub-agent lane. */
  lane: string;
  action: string;
  chips: Chip[];
  diff?: { added: number; removed: number };
  quote?: string;
  /** "note": a quoted block (notes, questions, the final reply). "aside": a short secondary line (narration, sub-agent results). */
  quoteStyle?: "note" | "aside";
  badge?: Badge;
  status: EntryStatus;
  at: string;
  endedAt?: string;
  phase: string;
  /** On a fork row: lanes that branch off below it. */
  forks?: string[];
  /** On a merge row: lanes that return on this row. */
  merges?: string[];
  /** Plain-text detail for tooltips and the transcript (e.g. the full command or error). */
  detail?: string;
}

export interface Agent {
  id: string;
  name: string;
  /** Legacy palette slot, retained in the receipt data. */
  color: number;
  /** Model ids observed in this agent’s session, when recorded. */
  models?: string[];
}

export interface Lane {
  id: string;
  agent: string;
  parent: string;
  /** Entry id of the row it forks from. */
  forkEntry?: string;
  /** Entry id of the row it merges into, when a return was recorded. */
  mergeEntry?: string;
  task?: string;
  returned: boolean;
}

export interface Totals {
  events: number;
  failed: number;
  warnings: number;
  added: number;
  removed: number;
  /** Every file the run read or changed. */
  files: string[];
  /** Files the run wrote or edited (shell writes can't be attributed and aren't counted). */
  filesChanged?: string[];
  durationMs: number;
  inputTokens: number;
  outputTokens: number;
  costUsd?: number;
  models: string[];
  subagents: number;
}

export interface Receipt {
  version: 1;
  title: string;
  task: string;
  sessionId: string;
  eveVersion?: string;
  working: boolean;
  outcome?: string;
  startedAt?: string;
  endedAt?: string;
  agents: Agent[];
  lanes: Lane[];
  entries: Entry[];
  totals: Totals;
}

export interface FoldOptions {
  /** Main agent display name; defaults to the session's agent name. */
  agentName?: string;
  /** Treat narration text as quoted notes on the next row. Default true. */
  narration?: boolean;
  /** Mark the run as settled even if the stream is still open (end-of-run export). */
  final?: boolean;
  /**
   * Stretch elapsed time since the run's first event by this factor (60 turns a second into a minute).
   * For demos and replays of scripted runs, where steps a second apart should read like real work.
   * Leave unset for real runs: a receipt should show the times things happened.
   */
  timeScale?: number;
  /** Redact secrets that look like API keys / tokens from all text. Default true. */
  redact?: boolean;
}
