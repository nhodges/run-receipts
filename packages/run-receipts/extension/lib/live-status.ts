// What the live page tells the viewer about its connection. Pure, so it is tested without a browser.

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
