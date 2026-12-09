import { resultLabel } from "./render.ts";
import type { Entry } from "./types.ts";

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

/** The printer and the line settle on the same clock. */
export const SETTLE_MS = 700;
/** Give each line enough time to finish printing before the next one arrives. */
export const STAGGER_MS = 220;

export const isInstant = (kind: string) => kind === "note" || kind === "merge" || kind === "open";
export const isSettling = (msSinceBorn: number) => msSinceBorn < SETTLE_MS;

export interface HeaderState {
  /** The run is over and every row is on screen. */
  done: boolean;
  /** A visible step is still running. */
  running: boolean;
  /** Time since the last non-instant row appeared; undefined when none has. */
  msSinceAppend?: number;
}

/** Keep the printer active while a visible line is still printing. */
export function headerStatus(s: HeaderState): { text: string; printing: boolean } {
  const inFlight = s.running || (s.msSinceAppend !== undefined && s.msSinceAppend < SETTLE_MS);
  const printing = !s.done && inFlight;
  return { text: s.done ? "Done" : printing ? "Printing" : "Live", printing };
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

export function printerFailure(entries: readonly Entry[]): string {
  const failed = entries.filter((e) => e.status === "failed").length;
  if (!failed) return "";
  const lastTestIndex = entries.findLastIndex((e) => e.kind === "test" && e.status !== "running");
  const lastTest = entries[lastTestIndex];
  if (lastTest?.status === "done") {
    const newerFailures = entries.slice(lastTestIndex + 1).filter((e) => e.status === "failed").length;
    return newerFailures ? `${newerFailures} FAIL` : `${failed} prior fail${failed === 1 ? "" : "s"}`;
  }
  const testFailure = lastTest?.status === "failed" ? resultLabel(lastTest) : "";
  return /^\d+\/\d+ FAIL$/.test(testFailure) ? testFailure : `${failed} FAIL`;
}
