import type { Chip, Entry, Receipt } from "./types.ts";

export interface RenderOptions {
  /** IANA time zone for row times. Defaults to the renderer's zone. */
  timeZone?: string;
  locale?: string;
  /** Show the totals expanded (static receipt) or collapsed to the one-line summary (live view). Default true. */
  footOpen?: boolean;
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]!);

const COL = 14; // px between lane columns
const X0 = 7; // x of the main rail
const DOT_Y = 19; // y of a row's dot (centre of its first text line)
const BEND = 16; // vertical room a fork/merge curve takes
const PALETTE = 6;

export const laneColor = (slot: number) => `var(--a${((slot % PALETTE) + PALETTE) % PALETTE})`;

const ICONS: Record<string, string> = {
  file: '<path d="M4 1.5h5l3 3v10H4z"/><path d="M9 1.5v3h3"/>',
  cmd: '<path d="M2.5 4.5l3 3-3 3"/><path d="M7.5 11h6"/>',
  tool: '<circle cx="8" cy="8" r="2.4"/><path d="M8 1.8v2M8 12.2v2M1.8 8h2M12.2 8h2M3.6 3.6l1.4 1.4M11 11l1.4 1.4M3.6 12.4L5 11M11 5l1.4-1.4"/>',
  pr: '<circle cx="4" cy="3.5" r="1.6"/><circle cx="4" cy="12.5" r="1.6"/><circle cx="12" cy="12.5" r="1.6"/><path d="M4 5.1v5.8M12 10.9V6.5a2 2 0 0 0-2-2H7.5"/><path d="M9 3l-1.5 1.5L9 6"/>',
  link: '<path d="M6.5 9.5l3-3"/><path d="M7 4.5l1-1a2.6 2.6 0 0 1 3.7 3.7l-1 1M9 11.5l-1 1a2.6 2.6 0 0 1-3.7-3.7l1-1"/>',
  query: '<circle cx="7" cy="7" r="4"/><path d="M10 10l3.5 3.5"/>',
  agent: '<circle cx="8" cy="5.5" r="2.5"/><path d="M3 14c.6-2.8 2.6-4.3 5-4.3s4.4 1.5 5 4.3"/>',
};

const KIND_LABEL: Record<string, string> = {
  read: "Read", search: "Search", edit: "Edit", tool: "Tool", test: "Test", fork: "Hand-off", merge: "Merge",
  note: "Note", ask: "Question", message: "Message", done: "Done", error: "Error", open: "Open lane",
};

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

function chipHtml(c: Chip, receipt: Receipt): string {
  const icon = `<svg viewBox="0 0 16 16" aria-hidden="true">${ICONS[c.kind] ?? ICONS.tool}</svg>`;
  const agent = c.agent ? receipt.agents.find((a) => a.id === c.agent) : undefined;
  const style = agent ? ` style="--c:${laneColor(agent.color)}"` : "";
  const title = c.title ? ` title="${esc(c.title)}"` : "";
  const href = safeHref(c.href);
  const body = `${icon}<span>${esc(c.label)}</span>`;
  return href
    ? `<a class="rr-chip k-${esc(c.kind)}" href="${esc(href)}" target="_blank" rel="noopener noreferrer"${title}${style}>${body}</a>`
    : `<span class="rr-chip k-${esc(c.kind)}"${title}${style}>${body}</span>`;
}

interface LaneSpan {
  id: string;
  col: number;
  parentCol: number;
  color: string;
  start: number; // row index the lane begins on (fork row for children)
  end: number; // row index it ends on (merge/open row), or Infinity when still open
  merged: boolean;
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

/** Lane columns and spans over the item list. */
export function layoutLanes(receipt: Receipt, items: Item[]): { spans: LaneSpan[]; cols: number } {
  const colorOf = (agentId: string) => laneColor(receipt.agents.find((a) => a.id === agentId)?.color ?? 0);
  const idx = (pred: (e: Entry) => boolean) => items.findIndex((it) => it.type === "entry" && pred(it.entry));
  const lastIdx = (pred: (e: Entry) => boolean) => {
    for (let i = items.length - 1; i >= 0; i--) {
      const it = items[i]!;
      if (it.type === "entry" && pred(it.entry)) return i;
    }
    return -1;
  };
  const firstMain = idx(() => true);
  const lastMain = lastIdx((e) => e.lane === "main");
  const main: LaneSpan = {
    id: "main", col: 0, parentCol: 0, color: colorOf(receipt.agents[0]?.id ?? ""),
    start: firstMain, end: receipt.working ? Infinity : Math.max(lastMain, lastIdx(() => true)), merged: false,
  };
  const spans: LaneSpan[] = [main];
  const occupied: Array<[number, number, number]> = []; // [col, start, end]
  let cols = 1;
  for (const l of receipt.lanes) {
    const start = idx((e) => e.id === l.forkEntry);
    if (start < 0) continue;
    const mergeAt = l.mergeEntry ? idx((e) => e.id === l.mergeEntry) : -1;
    const openAt = idx((e) => e.kind === "open" && e.lane === l.id);
    const end = mergeAt >= 0 ? mergeAt : openAt >= 0 ? openAt : receipt.working ? Infinity : Math.max(start + 1, lastIdx((e) => e.lane === l.id));
    let col = 1;
    while (occupied.some(([c, s, e]) => c === col && !(end < s || start > e))) col++;
    occupied.push([col, start, end]);
    cols = Math.max(cols, col + 1);
    const parent = spans.find((s) => s.id === l.parent) ?? main;
    spans.push({ id: l.id, col, parentCol: parent.col, color: colorOf(l.agent), start, end, merged: mergeAt >= 0 });
  }
  return { spans, cols };
}

const xOf = (col: number) => X0 + col * COL;

/** SVG for one row's slice of the rail. Lines use % heights so rows can grow freely. */
function gutterSvg(i: number, item: Item, spans: LaneSpan[], isNew: boolean): string {
  const parts: string[] = [];
  const isEntry = item.type === "entry";
  const entry = isEntry ? item.entry : undefined;
  const nu = isNew ? " seg-new" : "";
  const line = (x: number, y1: number | string, y2: number | string, color: string, cls = "") =>
    `<line class="rail ${cls}" x1="${x}" x2="${x}" y1="${y1}" y2="${y2}" stroke="${color}"/>`;
  for (const s of spans) {
    if (s.start < 0) continue;
    const x = xOf(s.col);
    const px = xOf(s.parentCol);
    const mine = entry && (entry.lane === s.id) && s.id !== "main";
    if (s.id === "main") {
      if (i < s.start || i > s.end) continue;
      const hasAbove = i > s.start;
      const hasBelow = i < s.end;
      if (!isEntry) {
        if (hasAbove || hasBelow) parts.push(line(x, 0, "100%", s.color));
        continue;
      }
      const y = entry!.lane === "main" ? DOT_Y : undefined;
      if (y === undefined) {
        parts.push(line(x, 0, "100%", s.color));
      } else {
        if (hasAbove) parts.push(line(x, 0, y, s.color, nu.trim()));
        if (hasBelow) parts.push(line(x, y, "100%", s.color, s.end === Infinity && i === lastEntryIndex(spans) ? "dash" : ""));
      }
      continue;
    }
    // Sub-agent lane.
    if (i < s.start || i > s.end) continue;
    if (i === s.start) {
      // Fork: bend out of the parent's dot, then run straight down.
      const bend = BEND - 4 + Math.min(3, s.col - s.parentCol) * 4;
      parts.push(`<path class="rail ${nu.trim()}" d="M${px} ${DOT_Y + 3} C ${px} ${DOT_Y + 3 + bend * 0.75}, ${x} ${DOT_Y + 3 + bend * 0.25}, ${x} ${DOT_Y + 3 + bend}" stroke="${s.color}"/>`);
      if (s.end > i) parts.push(line(x, DOT_Y + 3 + bend, "100%", s.color));
      continue;
    }
    if (i === s.end && s.merged) {
      // Merge: bend back into the parent's dot on this row.
      parts.push(`<path class="rail ${nu.trim()}" d="M${x} 0 C ${x} ${(DOT_Y - 3) * 0.6}, ${px} ${(DOT_Y - 3) * 0.4}, ${px} ${DOT_Y - 3}" stroke="${s.color}"/>`);
      continue;
    }
    if (mine) {
      parts.push(line(x, 0, DOT_Y, s.color, nu.trim()));
      if (i < s.end) parts.push(line(x, DOT_Y, "100%", s.color));
    } else {
      parts.push(line(x, 0, "100%", s.color));
    }
  }
  // Dot last so it sits on top of the lines.
  if (entry) {
    const s = spans.find((sp) => sp.id === entry.lane) ?? spans[0]!;
    const x = xOf(s.col);
    const fill = entry.status === "failed" ? "var(--fail)" : entry.status === "warning" && entry.kind !== "open" ? "var(--warn)" : s.color;
    if (entry.kind === "open") {
      parts.push(`<circle cx="${x}" cy="${DOT_Y}" r="4" fill="var(--card)" stroke="${s.color}" stroke-width="1.75" stroke-dasharray="2 2"/>`);
    } else if (entry.status === "running") {
      parts.push(`<circle class="rr-halo" cx="${x}" cy="${DOT_Y}" r="6.5" stroke="${s.color}"/><circle class="rr-dot" cx="${x}" cy="${DOT_Y}" r="4" fill="${s.color}"/><circle cx="${x}" cy="${DOT_Y}" r="1.6" fill="var(--card)"/>`);
    } else if (entry.kind === "ask") {
      parts.push(`<circle class="rr-dot" cx="${x}" cy="${DOT_Y}" r="4" fill="var(--card)" stroke="${fill}" stroke-width="2"/>`);
    } else {
      parts.push(`<circle class="rr-dot" cx="${x}" cy="${DOT_Y}" r="4" fill="${fill}"/>`);
    }
    if (isNew) parts.push(`<circle class="rr-spark" cx="${x}" cy="${DOT_Y}" r="3.5" fill="none" stroke="${s.color}" stroke-width="1.5"/>`);
  }
  return `<svg aria-hidden="true" focusable="false">${parts.join("")}</svg>`;
}

let _lastEntry = -1;
const lastEntryIndex = (_s: LaneSpan[]) => _lastEntry;

export function entryHtml(e: Entry, receipt: Receipt, opts: RenderOptions, withSeconds: boolean, prevTime?: string): string {
  const agent = receipt.agents.find((a) => a.id === e.agent) ?? receipt.agents[0]!;
  const color = laneColor(agent?.color ?? 0);
  const name = agent?.name ?? "Agent";
  const bits: string[] = [];
  bits.push(`<span class="rr-sr">${esc(KIND_LABEL[e.kind] ?? "Entry")}: </span>`);
  if (e.kind === "open") {
    bits.push(`<span class="rr-mark" style="--c:${color}" aria-hidden="true">${esc(name[0] ?? "?")}</span><b class="rr-agent">${esc(name)}</b> <span class="rr-act">· No return recorded</span>`);
  } else {
    bits.push(`<span class="rr-mark" style="--c:${color}" aria-hidden="true">${esc(name[0] ?? "?")}</span><b class="rr-agent">${esc(name)}</b>`);
    if (e.action) bits.push(` <span class="rr-act">${esc(e.action)}</span>`);
    for (const c of e.chips) bits.push(" " + chipHtml(c, receipt));
    if (e.diff && (e.diff.added || e.diff.removed)) {
      bits.push(` <span class="rr-diff" aria-label="${e.diff.added} lines added, ${e.diff.removed} removed">${e.diff.added ? `<ins>+${e.diff.added}</ins>` : ""}${e.diff.removed ? `<del>−${e.diff.removed}</del>` : ""}</span>`);
    }
    if (e.badge) bits.push(` <span class="rr-badge ${esc(e.badge.tone)}">${esc(e.badge.text)}</span>`);
  }
  const showDetail = e.detail && (e.status === "failed" || e.status === "warning");
  const title = e.detail && !showDetail ? ` title="${esc(e.detail)}"` : "";
  const more = showDetail ? `<details class="rr-more"><summary>${e.kind === "test" ? "Failing tests" : "Error"}</summary><pre>${esc(e.detail!)}</pre></details>` : "";
  const note = !e.quote ? "" : e.quoteStyle === "aside" ? `<p class="rr-aside">${quoteHtml(e.quote)}</p>` : `<blockquote class="rr-note">${quoteHtml(e.quote)}</blockquote>`;
  const shown = formatTime(e.at, opts, withSeconds);
  const time = e.at ? `<time datetime="${esc(e.at)}"${shown === prevTime ? ' class="same"' : ""}>${esc(shown)}</time>` : "<span></span>";
  return `<div class="rr-main"><p class="rr-line"${title}>${bits.join("")}</p>${note}${more}</div>${time}`;
}

export interface BodyParts {
  head: string;
  rows: Array<{ key: string; html: string; cls: string; style: string }>;
  gutterWidth: number;
  foot: string;
  count: string;
}

/** Render a receipt into keyed parts; the static page joins them, the live view patches them. */
export function renderParts(receipt: Receipt, opts: RenderOptions = {}, newKeys: Set<string> = new Set()): BodyParts {
  const items = itemsOf(receipt);
  const { spans, cols } = layoutLanes(receipt, items);
  _lastEntry = items.length - 1;
  const withSeconds = receipt.totals.durationMs < 30 * 60_000;
  const gutterWidth = X0 * 2 + (cols - 1) * COL;
  let prevTime: string | undefined;
  const rows = items.map((it, i) => {
    const key = it.type === "phase" ? `phase:${it.phase}:${i}` : it.entry.id;
    const isNew = newKeys.has(key);
    const svg = gutterSvg(i, it, spans, isNew);
    if (it.type === "phase") {
      return { key, cls: "rr-phase", style: "", html: `<div class="rr-gutter">${svg}</div><h2>${esc(it.phase)}</h2>` };
    }
    const e = it.entry;
    const html = entryHtml(e, receipt, opts, withSeconds, prevTime);
    prevTime = formatTime(e.at, opts, withSeconds);
    return {
      key,
      cls: `rr-row k-${e.kind} s-${e.status}`,
      style: "",
      html: `<div class="rr-gutter">${svg}</div>${html}`,
    };
  });
  const count = receipt.working ? "Working" : `${receipt.totals.events} event${receipt.totals.events === 1 ? "" : "s"}`;
  const head = `<header class="rr-head"><h1>${esc(receipt.title)}</h1><span class="rr-task" title="${esc(receipt.task)}">${esc(receipt.task)}</span><span class="rr-count${receipt.working ? " is-working" : ""}" role="status" aria-live="polite">${esc(count)}</span></header>`;
  return { head, rows, gutterWidth, foot: footHtml(receipt, opts), count };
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
