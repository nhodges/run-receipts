import type { Chip, Entry, Receipt } from "./types.ts";

export interface RenderOptions {
  /** IANA time zone for row times. Defaults to the renderer's zone. */
  timeZone?: string;
  locale?: string;
  /** Show the totals expanded (static receipt) or collapsed to the one-line summary (live view). Default true. */
  footOpen?: boolean;
  /** Header status override. The live view passes what it is showing right now ("Working" or the visible count). */
  status?: { text: string; working: boolean };
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]!);

const COL = 14; // px between lane columns
const X0 = 4; // x of the main rail
const DOT_Y = 18; // y of a row's dot (centre of its first text line)
const MIN_LANES = 3; // lanes the gutter always has room for, so text never shifts sideways when a fork arrives
const GUTTER_PAD = 7; // room right of the last lane
/** A fork curve leaves the parent this far above the fork row's bottom edge, after a short shared stem below the dot. A merge mirrors it. */
export const PEEL_IN = 10;
const PEEL_SPAN = 16; // height of the curve out to the next lane...
const PEEL_STEP = 1; // ...plus this much for every lane further out, so an outer branch lands a touch after an inner one
const PALETTE = 6;

export const laneColor = (slot: number) => `var(--a${((slot % PALETTE) + PALETTE) % PALETTE})`;

/** Width of the rail gutter for a number of lanes; never narrower than three lanes. */
export const gutterWidthFor = (cols: number) => X0 + (Math.max(cols, MIN_LANES) - 1) * COL + GUTTER_PAD;

const ICONS: Record<string, string> = {
  file: '<path d="M5 1.75h4.25L12.5 5v8a1.25 1.25 0 0 1-1.25 1.25h-6.5A1.25 1.25 0 0 1 3.5 13V3A1.25 1.25 0 0 1 4.75 1.75z"/><path d="M9 2v2.25a1 1 0 0 0 1 1h2.25"/>',
  cmd: '<path d="M2.5 4.5l3 3-3 3"/><path d="M7.5 11h6"/>',
  tool: '<circle cx="8" cy="8" r="2.4"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4L5 11M11 5l1.4-1.4"/>',
  pr: '<circle cx="4" cy="3.5" r="1.6"/><circle cx="4" cy="12.5" r="1.6"/><circle cx="12" cy="12.5" r="1.6"/><path d="M4 5.1v5.8M12 10.9V6.5a2 2 0 0 0-2-2H7.5"/><path d="M9 3l-1.5 1.5L9 6"/>',
  link: '<path d="M6.5 9.5l3-3"/><path d="M7 4.5l1-1a2.6 2.6 0 0 1 3.7 3.7l-1 1M9 11.5l-1 1a2.6 2.6 0 0 1-3.7-3.7l1-1"/>',
  query: '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>',
};

// The GitHub mark, used only for chips whose link points at github.com.
const GITHUB_MARK = '<svg class="solid" viewBox="0 0 16 16" aria-hidden="true"><path d="M8 0C3.58 0 0 3.58 0 8c0 3.54 2.29 6.53 5.47 7.59.4.07.55-.17.55-.38 0-.19-.01-.82-.01-1.49-2.01.37-2.53-.49-2.69-.94-.09-.23-.48-.94-.82-1.13-.28-.15-.68-.52-.01-.53.63-.01 1.08.58 1.23.82.72 1.21 1.87.87 2.33.66.07-.52.28-.87.51-1.07-1.78-.2-3.64-.89-3.64-3.95 0-.87.31-1.59.82-2.15-.08-.2-.36-1.02.08-2.12 0 0 .67-.21 2.2.82.64-.18 1.32-.27 2-.27s1.36.09 2 .27c1.53-1.04 2.2-.82 2.2-.82.44 1.1.16 1.92.08 2.12.51.56.82 1.27.82 2.15 0 3.07-1.87 3.75-3.65 3.95.29.25.54.73.54 1.48 0 1.07-.01 1.93-.01 2.2 0 .21.15.46.55.38A8.01 8.01 0 0 0 16 8c0-4.42-3.58-8-8-8z"/></svg>';

const KIND_LABEL: Record<string, string> = {
  read: "Read", search: "Search", edit: "Edit", tool: "Tool", test: "Test", fork: "Hand-off", merge: "Merge",
  note: "Note", ask: "Question", message: "Message", done: "Done", error: "Error", open: "Open lane",
};

/** A time of day at minute resolution ("9:15 AM"). Rows never show seconds; `withSeconds` is for the totals. */
export function formatTime(at: string | undefined, opts: RenderOptions = {}, withSeconds = false): string {
  if (!at) return "";
  const d = new Date(at);
  if (Number.isNaN(d.getTime())) return "";
  const fmt = (timeZone: string | undefined) => new Intl.DateTimeFormat(opts.locale ?? "en-US", {
    hour: "numeric", minute: "2-digit", ...(withSeconds ? { second: "2-digit" } : {}), timeZone,
  }).format(d);
  try {
    return fmt(opts.timeZone || undefined);
  } catch {
    // An unknown time zone (a typo in config or --tz) falls back to the host's zone instead of failing the render.
    return fmt(undefined);
  }
}

export function formatDuration(msTotal: number): string {
  const s = Math.round(msTotal / 1000);
  if (s < 60) return `${s}s`;
  const m = Math.floor(s / 60);
  if (m < 60) return `${m}m ${s % 60}s`;
  return `${Math.floor(m / 60)}h ${m % 60}m`;
}

/**
 * The 3×3 cell pattern of an agent's mark, row by row. Derived only from the agent's name, so the same
 * agent gets the same mark in every receipt; always between four and seven cells are lit.
 */
export function glyphCells(name: string): boolean[] {
  let h = 2166136261;
  for (const ch of name) {
    h ^= ch.codePointAt(0)!;
    h = Math.imul(h, 16777619) >>> 0;
  }
  h ^= h >>> 15;
  h = Math.imul(h, 0x2c1b3c6d) >>> 0;
  h ^= h >>> 12;
  let bits = h & 511;
  const seed = h >>> 9;
  const lit = () => bits.toString(2).replace(/0/g, "").length;
  for (let i = 0; lit() < 4; i++) bits |= 1 << ((seed + i * 5) % 9);
  for (let i = 0; lit() > 7; i++) bits &= ~(1 << ((seed + i * 7) % 9));
  return Array.from({ length: 9 }, (_, i) => Boolean(bits & (1 << i)));
}

/** An agent's mark: a bare 12×12 dot matrix in the agent's colour. */
export function glyphSvg(name: string, color: string): string {
  const cells = glyphCells(name)
    .map((on, i) => (on ? `<rect x="${(i % 3) * 4.4}" y="${Math.floor(i / 3) * 4.4}" width="3.2" height="3.2" rx=".4"/>` : ""))
    .join("");
  return `<svg class="rr-mark" style="--c:${color}" viewBox="0 0 12 12" aria-hidden="true">${cells}</svg>`;
}

function quoteHtml(text: string): string {
  // Escape first, then decorate: @mentions and `code` only.
  return esc(text)
    .replace(/`([^`\n]{1,120})`/g, "<code>$1</code>")
    .replace(/(^|[\s(])@([A-Za-z0-9_][\w.-]{0,38})/g, '$1<span class="m">@$2</span>');
}

function safeHref(href: string | undefined): string | undefined {
  if (!href) return undefined;
  try {
    const u = new URL(href);
    return u.protocol === "https:" || u.protocol === "http:" ? u.href : undefined;
  } catch {
    return undefined;
  }
}

const isGithub = (href: string | undefined) => {
  try {
    return href ? new URL(href).hostname === "github.com" : false;
  } catch {
    return false;
  }
};

function chipHtml(c: Chip, receipt: Receipt): string {
  const href = safeHref(c.href);
  const agent = c.agent ? receipt.agents.find((a) => a.id === c.agent) : undefined;
  // Agent chips carry the agent's own mark; a service icon appears only when the link names the service.
  const icon = c.kind === "agent"
    ? (agent ? glyphSvg(agent.name, laneColor(agent.color)) : "")
    : c.kind === "pr" && isGithub(href)
      ? GITHUB_MARK
      : `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[c.kind] ?? ICONS.tool}</svg>`;
  // A tooltip only when it says more than the chip already shows.
  const title = c.title && c.title !== c.label ? ` title="${esc(c.title)}"` : "";
  const body = `${icon}<span>${esc(c.label)}</span>`;
  return href
    ? `<a class="rr-chip k-${esc(c.kind)}" href="${esc(href)}" target="_blank" rel="noopener noreferrer"${title}>${body}</a>`
    : `<span class="rr-chip k-${esc(c.kind)}"${title}>${body}</span>`;
}

interface LaneGeo {
  id: string;
  col: number;
  parentCol: number;
  /** Row index of the fork row (-1 for the main lane). */
  fork: number;
  /** Row indices of this lane's own rows, in order. */
  dots: number[];
  /** Row index of the row the lane merges into, or -1. */
  merge: number;
}

type Item = { type: "phase"; phase: string } | { type: "entry"; entry: Entry };

/** Rows in display order, with a phase heading wherever the phase changes. */
export function itemsOf(receipt: Receipt): Item[] {
  const items: Item[] = [];
  let phase: string | undefined;
  for (const e of receipt.entries) {
    if (e.phase !== phase) {
      phase = e.phase;
      items.push({ type: "phase", phase });
    }
    items.push({ type: "entry", entry: e });
  }
  return items;
}

/** Lane columns and each lane's fork row, own rows and merge row over the item list. */
export function layoutLanes(receipt: Receipt, items: Item[]): { lanes: LaneGeo[]; cols: number } {
  const idx = (pred: (e: Entry) => boolean) => items.findIndex((it) => it.type === "entry" && pred(it.entry));
  const rowsOf = (lane: string) => items.flatMap((it, i) => (it.type === "entry" && it.entry.lane === lane ? [i] : []));
  const lanes: LaneGeo[] = [{ id: "main", col: 0, parentCol: 0, fork: -1, dots: rowsOf("main"), merge: -1 }];
  const occupied: Array<[number, number, number]> = []; // [col, start, end]
  let cols = 1;
  for (const l of receipt.lanes) {
    const fork = idx((e) => e.id === l.forkEntry);
    if (fork < 0) continue;
    const merge = l.mergeEntry ? idx((e) => e.id === l.mergeEntry) : -1;
    const dots = rowsOf(l.id).filter((i) => i > fork && (merge < 0 || i < merge));
    const end = merge >= 0 ? merge : receipt.working ? Infinity : Math.max(fork + 1, dots[dots.length - 1] ?? 0);
    let col = 1;
    while (occupied.some(([c, s, e]) => c === col && !(end < s || fork > e))) col++;
    occupied.push([col, fork, end]);
    cols = Math.max(cols, col + 1);
    const parent = lanes.find((s) => s.id === l.parent) ?? lanes[0]!;
    lanes.push({ id: l.id, col, parentCol: parent.col, fork, dots, merge });
  }
  return { lanes, cols };
}

const xOf = (col: number) => X0 + col * COL;
const n = (v: number) => String(Math.round(v * 100) / 100);

/** Height of the fork/merge curve between a parent lane and a lane `lanesApart` columns away. */
export const peelSpan = (lanesApart: number) => PEEL_SPAN + PEEL_STEP * (Math.max(1, Math.abs(lanesApart)) - 1);

/**
 * A fork curve from the parent lane (px) out to a lane (x): the four points of one cubic Bézier, as offsets
 * below its start. A symmetric S: it leaves and arrives vertical, bends evenly and never doubles back. A merge is its mirror.
 */
export function peel(px: number, x: number): Array<[number, number]> {
  const h = peelSpan((x - px) / COL);
  return [[px, 0], [px, h * 0.4], [x, h * 0.6], [x, h]];
}

/**
 * The rail, one SVG fragment list per row. Lanes are drawn dot to dot and stop at their latest dot.
 * Every piece is tagged with the row whose arrival created it (`data-seg`), so the live view can draw
 * exactly the new stretch of rail. Vertical lines use % heights so rows can grow freely.
 */
function railPieces(items: Item[], keys: string[], lanes: LaneGeo[]): string[][] {
  const rows: string[][] = items.map(() => []);
  const attrs = (owner: string) => `class="rail" data-seg="${esc(owner)}"`;
  // A vertical piece from `top` to the row's bottom edge, minus `cut` px (nested SVG: % lengths cannot be offset).
  const vline = (x: number, top: number, bottom: number | "100%", owner: string, cut = 0) =>
    cut
      ? `<svg y="${-cut}"><line ${attrs(owner)} x1="${x}" x2="${x}" y1="${top + cut}" y2="100%"/></svg>`
      : `<line ${attrs(owner)} x1="${x}" x2="${x}" y1="${top}" y2="${bottom}"/>`;
  for (const lane of lanes) {
    if (!lane.dots.length) continue; // nothing recorded in the lane yet: no rail
    const x = xOf(lane.col);
    const px = xOf(lane.parentCol);
    type Anchor = { i: number; t: "fork" | "dot" | "merge" };
    const anchors: Anchor[] = [
      ...(lane.fork >= 0 ? [{ i: lane.fork, t: "fork" as const }] : []),
      ...lane.dots.map((i) => ({ i, t: "dot" as const })),
      ...(lane.merge >= 0 ? [{ i: lane.merge, t: "merge" as const }] : []),
    ];
    for (let k = 1; k < anchors.length; k++) {
      const a = anchors[k - 1]!;
      const b = anchors[k]!;
      const owner = keys[b.i]!;
      if (a.t === "fork") {
        // A short stem below the fork dot, then the branch peels off across the row boundary.
        const p = peel(px, x).map(([cx, cy]) => `${n(cx)} ${n(cy - PEEL_IN)}`);
        rows[a.i]!.push(vline(px, DOT_Y, "100%", owner, PEEL_IN));
        rows[a.i]!.push(`<svg y="100%"><path ${attrs(owner)} d="M${p[0]} C${p[1]} ${p[2]} ${p[3]}"/></svg>`);
      }
      // How far the curve reaches past the row boundary, into the row after a fork or the row before a merge.
      const out = peelSpan(lane.col - lane.parentCol) - PEEL_IN;
      const from = a.t === "fork" ? a.i + 1 : a.i;
      const to = b.t === "merge" ? b.i - 1 : b.i;
      for (let r = from; r <= to; r++) {
        const top = r === a.i ? DOT_Y : a.t === "fork" && r === a.i + 1 ? out : 0;
        if (r === b.i) rows[r]!.push(vline(x, top, DOT_Y, owner));
        else if (b.t === "merge" && r === b.i - 1) rows[r]!.push(vline(x, top, "100%", owner, out));
        else rows[r]!.push(vline(x, top, "100%", owner));
      }
      if (b.t === "merge") {
        // Mirror of the fork: the lane stays vertical, then curves into the parent just above the merge dot.
        const p = peel(px, x).map(([cx, cy]) => `${n(cx)} ${n(PEEL_IN - cy)}`).reverse();
        rows[b.i]!.push(`<path ${attrs(owner)} d="M${p[0]} C${p[1]} ${p[2]} ${p[3]}"/>`);
        rows[b.i]!.push(vline(px, PEEL_IN, DOT_Y, owner));
      }
    }
  }
  return rows;
}

function dotSvg(entry: Entry, lanes: LaneGeo[]): string {
  const lane = lanes.find((l) => l.id === entry.lane) ?? lanes[0]!;
  const x = xOf(lane.col);
  if (entry.kind === "open") return `<circle class="rr-dot open" cx="${x}" cy="${DOT_Y}" r="3.5"/>`;
  const tone = entry.status === "failed" ? "fail" : entry.status === "warning" ? "warn" : "ok";
  // The halo is always there; CSS shows it only while the row's step is in flight.
  return `<circle class="rr-halo" cx="${x}" cy="${DOT_Y}" r="5.9"/><circle class="rr-dot ${tone}${entry.kind === "ask" ? " ask" : ""}" cx="${x}" cy="${DOT_Y}" r="4"/>`;
}

export function entryHtml(e: Entry, receipt: Receipt, opts: RenderOptions): string {
  const agent = receipt.agents.find((a) => a.id === e.agent) ?? receipt.agents[0]!;
  const name = agent?.name ?? "Agent";
  const mark = glyphSvg(name, laneColor(agent?.color ?? 0));
  const bits: string[] = [];
  bits.push(`<span class="rr-sr">${esc(KIND_LABEL[e.kind] ?? "Entry")}: </span>`);
  const showDetail = e.detail && (e.status === "failed" || e.status === "warning");
  if (e.kind === "open") {
    bits.push(`${mark}<b class="rr-agent">${esc(name)}</b> <span class="rr-act">· No return recorded</span>`);
  } else {
    bits.push(`${mark}<b class="rr-agent">${esc(name)}</b>`);
    if (e.action) bits.push(` <span class="rr-act">${esc(e.action)}</span>`);
    for (const c of e.chips) bits.push(" " + chipHtml(c, receipt));
    if (e.diff && (e.diff.added || e.diff.removed)) {
      bits.push(` <span class="rr-diff" aria-label="${e.diff.added} lines added, ${e.diff.removed} removed">${e.diff.added ? `<ins>+${e.diff.added}</ins>` : ""}${e.diff.removed ? `<del>−${e.diff.removed}</del>` : ""}</span>`);
    }
    const badge = e.badge ? `<span class="rr-badge ${esc(e.badge.tone)}">${esc(e.badge.text)}</span>` : "";
    if (showDetail) {
      // The badge is the disclosure: the row stays one line until the reader opens the details.
      const what = e.kind === "test" ? "Failing tests" : "Error";
      const tone = e.status === "failed" ? "fail" : "warn";
      bits.push(` <details class="rr-more"><summary title="${what}">${badge || `<span class="rr-badge ${tone}">${what}</span>`}<span class="rr-sr"> ${what}</span></summary><pre>${esc(e.detail!)}</pre></details>`);
    } else if (badge) bits.push(` ${badge}`);
  }
  // The row's tooltip is its detail, unless a chip on the row already shows exactly that.
  const shown = e.chips.some((c) => c.label === e.detail);
  const title = e.detail && !showDetail && !shown ? ` title="${esc(e.detail)}"` : "";
  const note = !e.quote ? "" : e.quoteStyle === "aside" ? `<p class="rr-aside">${quoteHtml(e.quote)}</p>` : `<blockquote class="rr-note">${quoteHtml(e.quote)}</blockquote>`;
  const time = e.at ? `<time datetime="${esc(e.at)}">${esc(formatTime(e.at, opts))}</time>` : "<span></span>";
  return `<div class="rr-main"><div class="rr-line"${title}>${bits.join("")}</div>${note}</div>${time}`;
}

export interface RowPart {
  key: string;
  cls: string;
  /** Entry id for an entry row; undefined for a phase heading. */
  entry?: string;
  /** The rail cell. Changes when rows arrive below; the live view patches it on its own. */
  gutter: string;
  /** The row's dot (and halo) as it appears inside `gutter`; empty for a phase heading. */
  dot: string;
  /** Everything right of the rail. */
  main: string;
  /** gutter + main. */
  html: string;
}

export interface BodyParts {
  head: string;
  rows: RowPart[];
  gutterWidth: number;
  foot: string;
  count: string;
}

/** "1 event", "12 events". */
export const countLabel = (events: number) => `${events} event${events === 1 ? "" : "s"}`;

/** Render a receipt into keyed parts; the static page joins them, the live view patches them. */
export function renderParts(receipt: Receipt, opts: RenderOptions = {}): BodyParts {
  const items = itemsOf(receipt);
  const { lanes, cols } = layoutLanes(receipt, items);
  const keys = items.map((it, i) => (it.type === "phase" ? `phase:${it.phase}:${i}` : it.entry.id));
  const rail = railPieces(items, keys, lanes);
  const rows = items.map((it, i): RowPart => {
    const key = keys[i]!;
    const dot = it.type === "entry" ? dotSvg(it.entry, lanes) : "";
    const gutter = `<div class="rr-gutter"><svg aria-hidden="true" focusable="false">${rail[i]!.join("")}${dot}</svg></div>`;
    if (it.type === "phase") {
      const main = `<h2>${esc(it.phase)}</h2>`;
      return { key, cls: "rr-phase", gutter, dot, main, html: gutter + main };
    }
    const e = it.entry;
    const main = entryHtml(e, receipt, opts);
    return { key, cls: `rr-row k-${e.kind} s-${e.status}`, entry: e.id, gutter, dot, main, html: gutter + main };
  });
  const working = opts.status?.working ?? receipt.working;
  const count = opts.status?.text ?? (receipt.working ? "Working" : countLabel(receipt.totals.events));
  const head = `<header class="rr-head"><h1>${esc(receipt.title)}</h1><span class="rr-task" title="${esc(receipt.task)}">${esc(receipt.task)}</span><span class="rr-count${working ? " is-working" : ""}" role="status" aria-live="polite">${esc(count)}</span></header>`;
  return { head, rows, gutterWidth: gutterWidthFor(cols), foot: footHtml(receipt, opts), count };
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

export function footHtml(r: Receipt, opts: RenderOptions = {}): string {
  const t = r.totals;
  const rows: Array<[string, string]> = [];
  if (r.startedAt) rows.push(["Started", `${formatTime(r.startedAt, opts, true)}`]);
  rows.push(["Duration", formatDuration(t.durationMs)]);
  rows.push(["Agents", String(r.agents.length) + (t.subagents ? ` (${t.subagents} sub-agent${t.subagents === 1 ? "" : "s"})` : "")]);
  const changed = t.filesChanged ?? [];
  rows.push(["Files changed", String(changed.length)]);
  if (t.files.length > changed.length) rows.push(["Files only read", String(t.files.length - changed.length)]);
  if (t.added || t.removed) rows.push(["Lines", `+${t.added} −${t.removed}`]);
  if (t.failed || t.warnings) rows.push(["Failed steps / warnings", `${t.failed} / ${t.warnings}`]);
  if (t.inputTokens || t.outputTokens) rows.push(["Tokens in / out", `${t.inputTokens.toLocaleString("en-US")} / ${t.outputTokens.toLocaleString("en-US")}`]);
  if (t.costUsd !== undefined) rows.push(["Cost", `$${t.costUsd.toFixed(4)}`]);
  if (t.models.length) rows.push([t.models.length === 1 ? "Model" : "Models", t.models.map((m) => m.split("/").pop()).join("\n")]);
  const status = r.working ? "in progress" : r.outcome ?? "settled";
  const lastTest = [...r.entries].reverse().find((e) => e.kind === "test" && e.badge);
  const prs = r.entries.flatMap((e) => e.chips.filter((c) => c.kind === "pr").map((c) => c.label));
  const failedSteps = t.failed ? `${t.failed} failed step${t.failed === 1 ? "" : "s"} along the way` : "";
  const summary = [cap(status), lastTest?.badge?.text ? `tests: ${lastTest.badge.text}` : "", failedSteps, ...prs].filter(Boolean).join(" · ");
  const body = rows.map(([k, v]) => `<dt>${esc(k)}</dt><dd>${esc(v)}</dd>`).join("");
  const open = opts.footOpen === false ? "" : " open";
  return `<footer class="rr-foot" aria-label="Run totals"><details class="rr-details"${open}><summary class="rr-sum">${esc(summary)}</summary><dl>${body}<dt class="rr-total">Total</dt><dd class="rr-total">${esc(`${t.events} events · ${status}`)}</dd></dl><p>${esc(r.sessionId)}${r.eveVersion ? ` · eve ${esc(r.eveVersion)}` : ""} · run receipts</p></details></footer>`;
}

export function rowsHtml(parts: BodyParts): string {
  return parts.rows.map((r) => `<li class="${r.cls}" data-key="${esc(r.key)}">${r.html}</li>`).join("");
}
