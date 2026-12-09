import type { Chip, Entry, Receipt } from "./types.ts";

export interface RenderOptions {
  /** IANA time zone for row times. Defaults to the renderer's zone. */
  timeZone?: string;
  locale?: string;
  /** Show the totals expanded. Defaults to true. */
  footOpen?: boolean;
  /** Use 24-hour time on the tape while preserving the transcript format. */
  clock24?: boolean;
}

const ESC: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };
export const esc = (s: unknown) => String(s ?? "").replace(/[&<>"']/g, (c) => ESC[c]!);

const LANE_GAP = 10;
const PATTERNS = ["solid", "dashed", "dotted", "double"] as const;
const pattern = (col: number) => PATTERNS[(col - 1) % PATTERNS.length] ?? "solid";
export const gutterWidthFor = (cols: number) => Math.max(38, (cols - 1) * LANE_GAP + 6);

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
    hour: opts.clock24 ? "2-digit" : "numeric", ...(opts.clock24 ? { hourCycle: "h23" as const } : {}), minute: "2-digit", ...(withSeconds ? { second: "2-digit" } : {}), timeZone,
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

interface LaneGeo {
  id: string;
  col: number;
  /** Row index of the fork row (-1 for the main lane). */
  fork: number;
  /** Row indices of this lane's own rows, in order. */
  nodes: number[];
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
  const lanes: LaneGeo[] = [{ id: "main", col: 0, fork: -1, nodes: rowsOf("main"), merge: -1 }];
  const occupied: Array<[number, number, number]> = []; // [col, start, end]
  let cols = 1;
  for (const l of receipt.lanes) {
    const fork = idx((e) => e.id === l.forkEntry);
    if (fork < 0) continue;
    const merge = l.mergeEntry ? idx((e) => e.id === l.mergeEntry) : -1;
    const nodes = rowsOf(l.id).filter((i) => i > fork && (merge < 0 || i < merge));
    const end = merge >= 0 ? merge : receipt.working ? Infinity : Math.max(fork + 1, nodes[nodes.length - 1] ?? 0);
    let col = 1;
    while (occupied.some(([c, s, e]) => c === col && !(end < s || fork > e))) col++;
    occupied.push([col, fork, end]);
    cols = Math.max(cols, col + 1);
    lanes.push({ id: l.id, col, fork, nodes, merge });
  }
  return { lanes, cols };
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

export function footHtml(r: Receipt, opts: RenderOptions = {}, finish = !r.working): string {
  const t = r.totals;
  const rows: Array<[string, string]> = [];
  if (r.startedAt) rows.push(["Started", `${formatTime(r.startedAt, { ...opts, clock24: true }, true)}`]);
  rows.push(["Duration", formatDuration(t.durationMs)]);
  rows.push(["Agents", String(r.agents.length) + (t.subagents ? ` (${t.subagents} sub-agent${t.subagents === 1 ? "" : "s"})` : "")]);
  const changed = t.filesChanged ?? [];
  rows.push(["Files changed", String(changed.length)]);
  if (t.files.length > changed.length) rows.push(["Files only read", String(t.files.length - changed.length)]);
  if (t.added || t.removed) rows.push(["Lines", `+${t.added} −${t.removed}`]);
  if (t.failed || t.warnings) rows.push(["Failed steps / warnings", `${t.failed} / ${t.warnings}`]);
  if (t.inputTokens || t.outputTokens) rows.push(["Tokens in / out", `${t.inputTokens.toLocaleString("en-US")} / ${t.outputTokens.toLocaleString("en-US")}`]);
  if (t.costUsd !== undefined) rows.push(["Cost", `$${t.costUsd.toFixed(4)}`]);
  const status = r.working ? "in progress" : r.outcome ?? "settled";
  const lastTest = [...r.entries].reverse().find((e) => e.kind === "test" && e.badge);
  const prs = r.entries.flatMap((e) => e.chips.filter((c) => c.kind === "pr").map((c) => c.label));
  const failedSteps = t.failed ? `${t.failed} failed step${t.failed === 1 ? "" : "s"} along the way` : "";
  const summary = [cap(status), lastTest?.badge?.text ? `tests: ${lastTest.badge.text}` : "", failedSteps, ...prs].filter(Boolean).join(" · ");
  const body = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt>${leader}<dd>${esc(v)}</dd></div>`).join("");
  const agentRows = r.agents.map((agent) => {
    const steps = r.entries.filter((e) => e.agent === agent.id && e.kind !== "open").length;
    return `<tr><th scope="row">${esc(agent.name)}</th><td>${esc(agent.models?.join(", ") || "—")}</td><td>${steps}</td></tr>`;
  }).join("");
  // Older receipts may have model ids without session attribution.
  const attributed = new Set(r.agents.flatMap((agent) => agent.models ?? []));
  const unassigned = t.models.filter((model) => !attributed.has(model));
  const models = unassigned.length ? `<p class="rr-aside">Unassigned models · ${esc(unassigned.join(", "))}</p>` : "";
  const outcome = /^(failed|error)$/i.test(status) ? "FAILED" : cap(status);
  const stamp = finish ? `<div class="rr-stamp${outcome === "FAILED" ? " fail" : ""}">${esc(outcome)}${lastTest ? `<small>${esc(resultLabel(lastTest).replace(/ PASS$/, " PASSED"))}</small>` : ""}</div>` : "";
  const barcode = finish ? barcodeHtml(r.sessionId) : "";
  const fine = `<p class="rr-fine">${esc(r.sessionId)}<br>${r.eveVersion ? `eve ${esc(r.eveVersion)} · ` : ""}run receipts${finish ? " · printed offline, no network" : ""}</p>`;
  return `<footer class="rr-foot" aria-label="Run totals"><details class="rr-details"${opts.footOpen === false ? "" : " open"}><summary class="rr-sum">${esc(summary)}</summary><dl>${body}</dl><table><thead><tr><th scope="col">Agent</th><th scope="col">Model</th><th scope="col">Steps</th></tr></thead><tbody>${agentRows}</tbody></table>${models}</details><div class="rr-grand"><span>Total</span>${leader}<span>${t.events} ${t.events === 1 ? "event" : "events"}<small>in ${formatDuration(t.durationMs)}</small></span></div>${stamp}${barcode}${fine}</footer>`;
}

const leader = '<span class="rr-leader" aria-hidden="true"></span>';

function barcodeHtml(id: string): string {
  let hash = 2166136261;
  for (const ch of id) hash = Math.imul(hash ^ ch.codePointAt(0)!, 16777619);
  const bars = Array.from({ length: 48 }, () => {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    return `<i style="width:${1 + (hash >>> 0) % 4}px"></i>`;
  });
  return `<div class="rr-barcode" aria-hidden="true">${bars.join("")}</div>`;
}

function resultLabel(e: Entry): string {
  const label = e.badge?.text ?? "";
  const failed = label.match(/^(\d+) of (\d+) failed$/i);
  if (failed) return `${failed[1]}/${failed[2]} FAIL`;
  const passed = label.match(/^(\d+) passed$/i);
  if (passed) return `${passed[1]}/${passed[1]} PASS`;
  if (e.status === "failed") return /^(?:failed|error)?$/i.test(label) ? "FAIL" : `${label} · FAIL`;
  return label;
}

function agentMarks(receipt: Receipt, lanes: LaneGeo[]): Map<string, string> {
  const columnByAgent = new Map(receipt.lanes.map((lane) => [lane.agent, lanes.find((l) => l.id === lane.id)?.col]));
  const used = new Set<string>();
  return new Map(receipt.agents.map((agent, index) => {
    const letters = agent.name.toUpperCase().normalize("NFKD").replace(/[^A-Z]/g, "");
    const first = letters[0] ?? "A";
    const second = letters.slice(1).replace(/[AEIOU]/g, "")[0] ?? letters[1] ?? first;
    let code = first + second;
    for (let suffix = 1; used.has(code); suffix++) code = first + suffix;
    used.add(code);
    const col = columnByAgent.get(agent.id) ?? index;
    return [agent.id, `<span class="rr-code ${index === 0 ? "primary" : pattern(col)}" title="${esc(agent.name)}" aria-hidden="true">${code}</span><span class="rr-sr">${esc(agent.name)} </span>`];
  }));
}

function itemHtml(item: Chip, marks: Map<string, string>): string {
  const mark = item.agent && marks.get(item.agent);
  if (mark) return mark;
  const href = safeHref(item.href);
  const title = item.title && item.title !== item.label ? ` title="${esc(item.title)}"` : "";
  const body = `${item.kind === "cmd" ? "$ " : ""}${esc(item.label)}`;
  return href
    ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer"${title}>${body}</a>`
    : `<b${title}>${body}</b>`;
}

export function entryHtml(e: Entry, receipt: Receipt, opts: RenderOptions, marks = agentMarks(receipt, layoutLanes(receipt, itemsOf(receipt)).lanes)): string {
  const bits = [
    `<span class="rr-sr">${esc(KIND_LABEL[e.kind] ?? "Entry")}: </span>`,
    marks.get(e.agent) ?? "",
    esc(e.kind === "open" ? "No return recorded" : e.action),
    ...e.chips.map((item) => itemHtml(item, marks)),
  ];
  const diff = e.diff && [
    e.diff.added ? `+${e.diff.added}` : "",
    e.diff.removed ? `<span class="rr-removed">−${e.diff.removed}</span>` : "",
  ].filter(Boolean).join(" ");
  const result = [diff, esc(resultLabel(e))].filter(Boolean).join(" · ");
  const amount = result ? `${leader}<strong class="rr-result ${esc(e.badge?.tone ?? "")}">${result}</strong>` : "";
  const disclose = e.status === "failed" || e.status === "warning";
  const detail = disclose && e.detail ? `<details class="rr-more"><summary>${e.status === "failed" ? "failure" : "warning"} details</summary><pre>${esc(e.detail)}</pre></details>` : "";
  const title = e.detail && !disclose && !e.chips.some((c) => c.label === e.detail) ? ` title="${esc(e.detail)}"` : "";
  const name = receipt.agents.find((agent) => agent.id === e.agent)?.name ?? "Agent";
  const note = !e.quote ? "" : e.quoteStyle === "aside"
    ? `<p class="rr-aside">${quoteHtml(e.quote)}</p>`
    : `<blockquote class="rr-note" data-from="${esc(`${KIND_LABEL[e.kind] ?? "Note"} · ${name}`)}">${quoteHtml(e.quote)}</blockquote>`;
  return `<div class="rr-main"><div class="rr-line"${title}><span class="rr-item">${bits.join(" ")}<span class="rr-caret" aria-hidden="true"></span></span>${amount}</div>${detail}${note}</div>`;
}

interface RowPart {
  key: string;
  cls: string;
  entry?: string;
  gutter: string;
  main: string;
}

interface BodyParts {
  head: string;
  rows: RowPart[];
  gutterWidth: number;
}

export const lineCount = (n: number) => `${n} line${n === 1 ? "" : "s"}`;

export function tapeHead(receipt?: Receipt, opts: RenderOptions = {}): string {
  const id = receipt?.sessionId ?? "";
  const short = id.length > 14 ? `${id.slice(0, 6)}…${id.slice(-4)}` : id;
  const opened = formatTime(receipt?.startedAt, { ...opts, clock24: true }, true);
  const count = receipt?.agents.length ?? 0;
  const meta = [opened && `Opened ${opened}`, count && `${count} agent${count === 1 ? "" : "s"}`].filter(Boolean).join(" · ");
  return `<header class="rr-head"><div class="rr-brand"><b>Run</b> Receipt</div><h1>${esc(receipt?.task || (receipt ? "Untitled run" : "Live run"))}</h1>${meta ? `<div class="rr-meta">${esc(meta)}</div>` : ""}${short ? `<div class="rr-meta" title="${esc(id)}">No. ${esc(short)}</div>` : ""}</header><div class="rr-cols" aria-hidden="true"><span>Time</span><span>Item</span><span>Result</span></div>`;
}

export function renderParts(receipt: Receipt, opts: RenderOptions = {}): BodyParts {
  const items = itemsOf(receipt);
  const { lanes, cols } = layoutLanes(receipt, items);
  const marks = agentMarks(receipt, lanes);
  const brackets: string[][] = items.map(() => []);
  for (const lane of lanes.slice(1)) {
    const last = lane.nodes.at(-1) ?? lane.fork;
    const end = lane.merge >= 0 ? lane.merge : last;
    for (let i = lane.fork; i <= end; i++) {
      const kind = i === lane.fork ? "start" : i === lane.merge ? "end" : lane.nodes.includes(i) ? "node" : "thru";
      const tip = i === last && lane.merge < 0 ? " tip" : "";
      brackets[i]!.push(`<i class="rr-bracket ${pattern(lane.col)} ${kind}${tip}" style="--lane-x:${lane.col * LANE_GAP}px"></i>`);
    }
  }
  const rows = items.map((it, i): RowPart => {
    const gutter = `<span class="rr-gutter" aria-hidden="true">${brackets[i]!.join("")}</span>`;
    if (it.type === "phase") return { key: `phase:${it.phase}:${i}`, cls: "rr-phase", gutter, main: `<h2>${esc(it.phase)}</h2>` };
    const e = it.entry;
    const time = e.at ? `<time datetime="${esc(e.at)}">${esc(formatTime(e.at, { ...opts, clock24: true }))}</time>` : "";
    return { key: e.id, cls: `rr-row k-${e.kind} s-${e.status}`, entry: e.id, gutter, main: time + entryHtml(e, receipt, opts, marks) };
  });
  return { head: tapeHead(receipt, opts), rows, gutterWidth: gutterWidthFor(cols) };
}

export function rowsHtml(parts: BodyParts): string {
  return parts.rows.map((r) => `<li class="${r.cls}" data-key="${esc(r.key)}">${r.gutter}${r.main}</li>`).join("");
}
