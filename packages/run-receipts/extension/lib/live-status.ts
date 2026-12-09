// What the live page tells the viewer about its connection and the run's pace. Pure, so it is tested without a browser.

export const RETRY_BUDGET = 20;

export interface ConnectionState {
  /** Failed attempts in a row (0 after any snapshot). */
  attempt: number;
  /** Rows are already on screen. */
  hasRows: boolean;
  /** The server answered with a refusal that retrying won't change (4xx other than 408/429). */
  refusal?: string;
}

export interface ConnectionView {
  text: string;
  tone: "info" | "warn" | "bad";
  /** Delay before the next try; undefined = stop retrying. */
  retryInMs?: number;
}

/** Quiet for the first retries, then a visible warning with the rows kept, then a final "disconnected". */
export function connectionView(s: ConnectionState): ConnectionView {
  if (s.refusal) return { text: s.refusal, tone: "bad" };
  if (s.attempt >= RETRY_BUDGET) return { text: "Lost the connection to the run. Reload the page to try again.", tone: "bad" };
  const retryInMs = Math.min(8000, 500 * 2 ** s.attempt);
  if (s.attempt < 2) return { text: "", tone: "info", retryInMs };
  return { text: s.hasRows ? "Connection lost. Retrying… The log below may be out of date." : "Can't reach the run yet. Retrying…", tone: "warn", retryInMs };
}

/** Text for a refusal response: the server's own message when it sent one. */
export function refusalText(status: number, serverText: string): string {
  const why = serverText.trim().replace(/\s+/g, " ").slice(0, 200);
  return `Can't open this run (HTTP ${status})${why ? `: ${why}` : "."}`;
}

export const isRefusal = (status: number) => status >= 400 && status < 500 && status !== 408 && status !== 429;

/** How long a new row counts as "in flight": the header says "Working" and the row keeps its halo. */
export const SETTLE_MS = 650;
/** Gap between rows of one snapshot, so a burst (fork children, merges) lands as distinct beats. */
export const STAGGER_MS = 120;

/** Rows that are a fact the moment they appear (a note, a merge): they only bump the count. */
export const isInstant = (kind: string) => kind === "note" || kind === "merge";

export interface HeaderState {
  /** Event rows on screen right now. */
  events: number;
  /** The run is over and every row is on screen. */
  done: boolean;
  /** A visible step is still running. */
  running: boolean;
  /** Time since the last non-instant row appeared; undefined when none has. */
  msSinceAppend?: number;
}

/** The header's right-hand status: "Working" while a step is in flight, otherwise the visible count. */
export function headerStatus(s: HeaderState): { text: string; working: boolean } {
  const inFlight = s.running || (s.msSinceAppend !== undefined && s.msSinceAppend < SETTLE_MS);
  if (!s.done && (inFlight || s.events === 0)) return { text: "Working", working: true };
  return { text: `${s.events} event${s.events === 1 ? "" : "s"}`, working: false };
}

/**
 * Which rows of a snapshot to show now. The first snapshot shows everything (opening a run in progress
 * should not replay it); after that rows appear one at a time, `later` more waiting STAGGER_MS apart.
 */
export function revealStep(shown: ReadonlySet<string>, ids: readonly string[], first: boolean): { now: string[]; later: number } {
  const pending = ids.filter((id) => !shown.has(id));
  if (first || pending.length <= 1) return { now: pending, later: 0 };
  return { now: [pending[0]!], later: pending.length - 1 };
}
