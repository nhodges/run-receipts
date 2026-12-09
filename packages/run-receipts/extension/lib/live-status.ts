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

/**
 * How long a new row counts as "in flight", measured from the moment it appears. The header says "Working"
 * and the row keeps its arrival look for exactly this long, so the header's count, the row's final dot colour
 * and its badge all land in the same frame.
 */
export const SETTLE_MS = 700;
/** A new row's dot shows up this long after the row, once the rail has been drawn down to it. */
export const DOT_MS = 220;
/** Gap between rows of one snapshot, so a burst (fork children, merges) lands as distinct beats. */
export const STAGGER_MS = 120;

/** Rows that are a fact the moment they appear (a note, a merge): they only bump the count. */
export const isInstant = (kind: string) => kind === "note" || kind === "merge";

/** A row is still settling: updates to its look (running → done, a failure badge) wait until it is not. */
export const isSettling = (msSinceBorn: number) => msSinceBorn < SETTLE_MS;

/**
 * Whether a row that just appeared gets the "step in flight" look (halo, flickering mark, bright dot).
 * Only real steps of a run that is still going do: a note or a merge is a fact already, and so is every
 * row of a finished run.
 */
export const arrivesWorking = (kind: string, runDone: boolean) => !runDone && !isInstant(kind) && kind !== "open";

/** The scroll thumb stays visible this long after the log last moved, then fades out. */
export const THUMB_IDLE_MS = 600;

/** The thumb shows while it is dragged and for THUMB_IDLE_MS after the last scroll; never before the first one. */
export const thumbVisible = (msSinceScroll: number | undefined, dragging = false) =>
  dragging || (msSinceScroll !== undefined && msSinceScroll < THUMB_IDLE_MS);

const THUMB_TOP = 4; // px between the log's top edge and the thumb's track
const THUMB_BOTTOM = 3; // ...and between the track and the card's bottom edge

/** Where the scroll thumb sits inside the log (px from its top) and how tall it is; undefined when nothing overflows. */
export function thumbBox(clientHeight: number, scrollHeight: number, scrollTop: number): { top: number; height: number; travel: number } | undefined {
  const over = scrollHeight - clientHeight;
  if (over < 2) return undefined;
  const track = clientHeight - THUMB_TOP - THUMB_BOTTOM;
  const height = Math.min(track, Math.max(24, (clientHeight / scrollHeight) * track));
  const travel = track - height;
  const at = Math.min(1, Math.max(0, scrollTop / over));
  return { top: THUMB_TOP + at * travel, height, travel };
}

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
