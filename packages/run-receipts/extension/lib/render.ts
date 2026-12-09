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

const PATTERNS = ["solid", "dashed", "dotted", "double"] as const;
const pattern = (col: number) => PATTERNS[(col - 1) % PATTERNS.length] ?? "solid";

export const gutterWidthFor = (cols: number) => Math.max(1, cols - 2) * 16 + 32;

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
export function layoutLanes(receipt: Receipt, items: Item[]): { lanes: LaneGeo[]; cols: number; pending: Map<Chip, number> } {
  const rowById = new Map(items.flatMap((it, i) => it.type === "entry" ? [[it.entry.id, i] as const] : []));
  const rowsOf = (lane: string) => items.flatMap((it, i) => (it.type === "entry" && it.entry.lane === lane ? [i] : []));
  const lanes: LaneGeo[] = [{ id: "main", col: 0, fork: -1, nodes: rowsOf("main"), merge: -1 }];
  const pending = new Map<Chip, number>();
  const ends = [Infinity]; // Column zero belongs to the main lane.
  const reserve = (fork: number, end: number) => {
    const free = ends.findIndex((last) => last < fork);
    const col = free < 0 ? ends.length : free;
    ends[col] = end;
    return col;
  };

  for (const [fork, item] of items.entries()) {
    if (item.type !== "entry" || item.entry.kind !== "fork") continue;
    const children = receipt.lanes.filter((lane) => lane.forkEntry === item.entry.id);
    for (const chip of item.entry.chips) {
      if (chip.kind !== "agent") continue;
      const index = children.findIndex((lane) => lane.agent === chip.agent);
      if (index < 0) pending.set(chip, reserve(fork, Infinity));
      else addLane(children.splice(index, 1)[0]!);
    }
    for (const lane of children) addLane(lane);

    function addLane(lane: Receipt["lanes"][number]) {
      const merge = rowById.get(lane.mergeEntry ?? "") ?? -1;
      const nodes = rowsOf(lane.id).filter((i) => i > fork && (merge < 0 || i < merge));
      const end = merge >= 0 ? merge : receipt.working ? Infinity : nodes.at(-1) ?? fork;
      lanes.push({ id: lane.id, col: reserve(fork, end), fork, nodes, merge });
    }
  }
  return { lanes, cols: ends.length, pending };
}

const cap = (s: string) => (s ? s[0]!.toUpperCase() + s.slice(1) : s);

function separated(parts: string[]): string {
  return parts.filter(Boolean).map(esc).join(" ·&nbsp;");
}

export function runStatus(receipt?: Receipt): string {
  return !receipt ? "Waiting" : receipt.working ? "Live" : cap(receipt.outcome ?? "done");
}

export function footHtml(r: Receipt, opts: RenderOptions = {}, offline = true): string {
  const finish = !r.working;
  const t = r.totals;
  const rows: Array<[string, string]> = [];
  if (r.startedAt) rows.push(["Started", `${formatTime(r.startedAt, { ...opts, clock24: true }, true)}`]);
  rows.push(["Duration", formatDuration(t.durationMs)]);
  rows.push(["Agents", String(r.agents.length) + (t.subagents ? ` (${t.subagents} sub-agent${t.subagents === 1 ? "" : "s"})` : "")]);
  const changed = t.filesChanged ?? [];
  rows.push(["Files changed (via file tools)", String(changed.length)]);
  if (t.files.length > changed.length) rows.push(["Files only read", String(t.files.length - changed.length)]);
  if (t.added || t.removed) rows.push(["Lines (via file tools)", `+${t.added} −${t.removed}`]);
  if (t.failed || t.warnings) rows.push(["Failed steps / warnings", `${t.failed} / ${t.warnings}`]);
  if (t.inputTokens || t.outputTokens) rows.push(["Tokens in / out", `${t.inputTokens.toLocaleString("en-US")} / ${t.outputTokens.toLocaleString("en-US")}`]);
  if (t.costUsd !== undefined) rows.push(["Cost", `$${t.costUsd.toFixed(4)}`]);
  const status = r.working ? "in progress" : runStatus(r);
  const lastTest = [...r.entries].reverse().find((e) => e.kind === "test" && e.badge);
  const prs = r.entries.flatMap((e) => e.chips.filter((c) => c.kind === "pr").map((c) => c.label));
  const failedSteps = t.failed ? `${t.failed} failed step${t.failed === 1 ? "" : "s"} along the way` : "";
  const summaryDetails = [lastTest?.badge?.text ? `tests: ${lastTest.badge.text}` : "", failedSteps, ...prs]
    .filter(Boolean).map((part) => `<span>${esc(part)}</span>`).join(" ");
  const summary = esc(cap(status)) + (summaryDetails ? `<span class="rr-sum-details">${summaryDetails}</span>` : "");
  const body = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt>${leader}<dd>${esc(v)}</dd></div>`).join("");
  const agentRows = r.agents.map((agent) => {
    const steps = r.entries.filter((e) => e.agent === agent.id && e.kind !== "open").length;
    return `<tr><th scope="row">${esc(agent.name)}</th><td>${esc(agent.models?.join(", ") || "—").replace(/[/_.-]/g, "$&<wbr>")}</td><td>${steps}</td></tr>`;
  }).join("");
  // Older receipts may have model ids without session attribution.
  const attributed = new Set(r.agents.flatMap((agent) => agent.models ?? []));
  const unassigned = t.models.filter((model) => !attributed.has(model));
  const models = unassigned.length ? `<p class="rr-aside">Unassigned models · ${esc(unassigned.join(", "))}</p>` : "";
  const outcome = /^(failed|error)$/i.test(status) ? "FAILED" : cap(status);
  const stamp = finish ? `<div class="rr-stamp${outcome === "FAILED" ? " fail" : ""}">${esc(outcome)}${lastTest ? `<small>${esc(resultLabel(lastTest).replace(/ PASS$/, " PASSED"))}</small>` : ""}</div>` : "";
  const barcode = finish ? barcodeHtml(r.sessionId) : "";
  const fine = `<p class="rr-fine"><span class="rr-session-id">${esc(r.sessionId)}</span>${separated([r.eveVersion ? `eve ${r.eveVersion}` : "", "run receipts"])}${finish && offline ? "<br>printed offline · no network" : ""}</p>`;
  return `<footer class="rr-foot" aria-label="Run totals"><details class="rr-details"${opts.footOpen === false ? "" : " open"}><summary class="rr-sum">${summary}</summary><dl>${body}</dl><table><thead><tr><th scope="col">Agent</th><th scope="col">Model</th><th scope="col">Steps</th></tr></thead><tbody>${agentRows}</tbody></table>${models}</details><div class="rr-grand"><span>Total</span>${leader}<span>${t.events} ${t.events === 1 ? "event" : "events"}<small>in ${formatDuration(t.durationMs)}</small></span></div>${stamp}${barcode}${fine}</footer>`;
}

const leader = '<span class="rr-leader" aria-hidden="true"></span>';

function barcodeHtml(id: string): string {
  let hash = 2166136261;
  for (const ch of id) hash = Math.imul(hash ^ ch.codePointAt(0)!, 16777619);
  const bars = Array.from({ length: 48 }, () => {
    hash ^= hash << 13;
    hash ^= hash >>> 17;
    hash ^= hash << 5;
    return `<i style="width:${1 + (hash >>> 0) % 3}px;margin-inline-end:${(hash >>> 8) % 3}px"></i>`;
  });
  return `<div class="rr-barcode" aria-hidden="true">${bars.join("")}</div>`;
}

export function resultLabel(e: Entry): string {
  const label = e.badge?.text ?? "";
  const failed = label.match(/^(\d+) of (\d+) failed$/i);
  if (failed) return `${failed[1]}/${failed[2]} FAIL`;
  const passed = label.match(/^(\d+) passed$/i);
  if (passed) return `${passed[1]}/${passed[1]} PASS`;
  if (e.status === "failed") return /^(?:failed|error)?$/i.test(label) ? "FAIL" : `${label} · FAIL`;
  return label;
}

function agentCode(name: string): string {
  const letters = name.toUpperCase().normalize("NFKD").replace(/[^A-Z]/g, "");
  const first = letters[0] ?? "A";
  return first + (letters.slice(1).replace(/[AEIOU]/g, "")[0] ?? letters[1] ?? first);
}

function agentMark(name: string, code: string, style: string): string {
  return `<span class="rr-code ${style}" title="${esc(name)}" aria-hidden="true">${code}</span><span class="rr-sr">${esc(name)} </span>`;
}

function agentMarks(receipt: Receipt, lanes: LaneGeo[]): Map<string, string> {
  const columnByAgent = new Map(receipt.lanes.map((lane) => [lane.agent, lanes.find((l) => l.id === lane.id)?.col]));
  const used = new Set<string>();
  return new Map(receipt.agents.map((agent, index) => {
    const base = agentCode(agent.name);
    let code = base;
    for (let suffix = 1; used.has(code); suffix++) code = base[0] + String(suffix);
    used.add(code);
    const col = columnByAgent.get(agent.id) ?? index;
    return [agent.id, agentMark(agent.name, code, index === 0 ? "primary" : pattern(col))];
  }));
}

const caret = '<span class="rr-caret" aria-hidden="true"></span>';

function withCaret(text: string): string {
  return text.replace(/\S+$/, (word) => `<span class="rr-token">${word}${caret}</span>`);
}

function itemHtml(item: Chip, marks: Map<string, string>, pending: Map<Chip, number>, last: boolean): string {
  const mark = item.agent && marks.get(item.agent);
  if (item.kind === "agent" || mark) {
    return (mark || agentMark(item.label, agentCode(item.label), pattern(pending.get(item) ?? 1))) + (last ? caret : "");
  }
  const href = safeHref(item.href);
  const title = item.title && item.title !== item.label ? ` title="${esc(item.title)}"` : "";
  const label = esc(item.label);
  let body = last ? withCaret(label) : label;
  if (item.kind === "cmd") {
    const first = /^\S*/.exec(label)![0];
    const tail = label.slice(first.length);
    body = label === "node --test"
      ? `<span class="rr-token">$&nbsp;${label}${last ? caret : ""}</span>`
      : `<span class="rr-token">$&nbsp;${first}${last && !tail ? caret : ""}</span>${last ? withCaret(tail) : tail}`;
    body = `<span class="rr-command">${body}</span>`;
  }
  return href
    ? `<a href="${esc(href)}" target="_blank" rel="noopener noreferrer"${title}>${body}</a>`
    : `<b${title}>${body}</b>`;
}

export function joinAgentNames(names: string[]): string {
  if (names.length < 2) return names[0] ?? "";
  return `${names.slice(0, -1).join(", ")} and ${names.at(-1)}`;
}

export function entryHtml(e: Entry, receipt: Receipt, opts: RenderOptions, layout = layoutLanes(receipt, itemsOf(receipt)), marks = agentMarks(receipt, layout.lanes)): string {
  const chips = e.chips.map((item, i) => itemHtml(item, marks, layout.pending, i === e.chips.length - 1));
  const action = esc(e.kind === "open" ? "No return recorded" : e.action);
  const agentList = chips.length > 0 && e.chips.every((item) => item.kind === "agent");
  const agentTail = chips.length > 1 ? `<span class="rr-agent-tail">and ${chips.at(-1)}</span>` : "";
  const agentNames = agentTail ? `${chips.slice(0, -1).join(", ")} ${agentTail}` : chips[0];
  const bits = [
    `<span class="rr-sr">${esc(KIND_LABEL[e.kind] ?? "Entry")}: </span>`,
    chips.length ? action : withCaret(action),
    agentList ? `<span class="rr-agent-list">${agentNames}</span>` : chips.join(" "),
  ];
  const diff = e.diff && [
    e.diff.added ? `+${e.diff.added}` : "",
    e.diff.removed ? `<span class="rr-removed">−${e.diff.removed}</span>` : "",
  ].filter(Boolean).join(" ");
  const label = esc(resultLabel(e));
  const result = [diff, label].filter(Boolean).join(" · ");
  const amount = result ? `<span class="rr-amount${diff && !label ? " rr-diff" : ""}">${leader}<strong class="rr-result ${esc(e.badge?.tone ?? "")}">${result}</strong></span>` : "";
  const disclose = e.status === "failed" || e.status === "warning";
  const detail = disclose && e.detail ? `<details class="rr-more"><summary>${e.status === "failed" ? "failure" : "warning"} details</summary><pre>${esc(e.detail).replace(/^([✖×•] .*)(?:\r?\n|$)/gm, '<span class="rr-detail-bullet">$1</span>')}</pre></details>` : "";
  const title = e.detail && !disclose && !e.chips.some((c) => c.label === e.detail) ? ` title="${esc(e.detail)}"` : "";
  const name = receipt.agents.find((agent) => agent.id === e.agent)?.name ?? "Agent";
  const note = !e.quote ? "" : e.quoteStyle === "aside"
    ? `<p class="rr-aside">${quoteHtml(e.quote)}</p>`
    : `<blockquote class="rr-note"><span class="rr-note-label">${esc(`${e.kind === "note" ? "Annotation" : KIND_LABEL[e.kind] ?? "Note"} · ${name}`)}</span>${quoteHtml(e.quote)}</blockquote>`;
  return `<div class="rr-main"><span class="rr-badge">${marks.get(e.agent) ?? ""}</span><div class="rr-line"${title}><span class="rr-item">${bits.filter(Boolean).join(" ")}</span>${amount}</div>${detail}${note}</div>`;
}

interface RowPart {
  key: string;
  cls: string;
  entry?: string;
  branch?: boolean;
  gutter: string;
  main: string;
}

interface BodyParts {
  head: string;
  title: string;
  rows: RowPart[];
  laneSpans: number;
  gutterWidth: number;
}

export const lineCount = (n: number) => `${n} line${n === 1 ? "" : "s"}`;

function tapeTitle(receipt?: Receipt): string {
  return receipt?.task || (receipt ? "Untitled run" : "Live run");
}

export function runStrip(receipt?: Receipt): string {
  return `<div class="rr-run"><span class="rr-run-title">${esc(tapeTitle(receipt))}</span><span class="rr-run-state">${esc(runStatus(receipt))}</span></div>`;
}

export function tapeHead(receipt?: Receipt, opts: RenderOptions = {}, offline = false): string {
  const id = receipt?.sessionId ?? "";
  const serial = id.replace(/^session_/i, "");
  const short = serial.length > 14 ? `${serial.slice(0, 6)}…${serial.slice(-4)}` : serial;
  const opened = formatTime(receipt?.startedAt, { ...opts, clock24: true }, true);
  const count = receipt?.agents.length ?? 0;
  const meta = [opened && `Opened ${opened}`, count ? `${count} agent${count === 1 ? "" : "s"}` : "", offline ? runStatus(receipt) : ""];
  return `<header class="rr-head"><div class="rr-brand"><b>Run</b> Receipt</div><h1>${esc(tapeTitle(receipt))}</h1>${meta.some(Boolean) ? `<div class="rr-meta">${separated(meta)}</div>` : ""}${short ? `<div class="rr-meta" title="${esc(id)}">No. ${esc(short)}</div>` : ""}</header><div class="rr-cols" aria-hidden="true"><span>Time</span><span>Item</span><span>Result</span></div>`;
}

export function renderParts(receipt: Receipt, opts: RenderOptions = {}, offline = false): BodyParts {
  const items = itemsOf(receipt);
  const layout = layoutLanes(receipt, items);
  const { lanes, cols, pending } = layout;
  const marks = agentMarks(receipt, lanes);
  const brackets: string[][] = items.map(() => []);
  for (const lane of lanes.slice(1)) {
    const last = lane.nodes.at(-1) ?? lane.fork;
    const end = lane.merge >= 0 ? lane.merge : last;
    for (let i = lane.fork; i <= end; i++) {
      const kind = i === lane.fork ? "start" : i === lane.merge ? "end" : lane.nodes.includes(i) ? "node" : "thru";
      const tip = i === last && lane.merge < 0 ? " tip" : "";
      brackets[i]!.push(`<i class="rr-bracket ${pattern(lane.col)} ${kind}${tip}" style="--lane-index:${lane.col - 1}"></i>`);
    }
  }
  for (const [i, item] of items.entries()) {
    if (item.type !== "entry") continue;
    for (const chip of item.entry.chips) {
      const col = pending.get(chip);
      if (col !== undefined) brackets[i]!.push(`<i class="rr-bracket ${pattern(col)} start tip" style="--lane-index:${col - 1}"></i>`);
    }
  }
  const rows = items.map((it, i): RowPart => {
    const gutter = `<span class="rr-gutter" aria-hidden="true">${brackets[i]!.join("")}</span>`;
    if (it.type === "phase") return { key: `phase:${it.phase}:${i}`, cls: "rr-phase", gutter, main: `<h2>${esc(it.phase)}</h2>` };
    const e = it.entry;
    const time = e.at ? `<time datetime="${esc(e.at)}">${esc(formatTime(e.at, { ...opts, clock24: true }))}</time>` : "";
    return { key: e.id, cls: `rr-row k-${e.kind} s-${e.status}`, entry: e.id, branch: e.lane !== "main" || e.kind === "fork", gutter, main: time + entryHtml(e, receipt, opts, layout, marks) };
  });
  return { head: tapeHead(receipt, opts, offline), title: tapeTitle(receipt), rows, laneSpans: Math.max(1, cols - 2), gutterWidth: gutterWidthFor(cols) };
}

export function rowsHtml(parts: BodyParts): string {
  return parts.rows.map((r) => `<li class="${r.cls}" data-key="${esc(r.key)}">${r.gutter}${r.main}</li>`).join("");
}

/** Mark amounts that flex onto a second line without changing their wrap threshold. */
export function updateWrappedResults(list: Element): void {
  for (const amount of list.querySelectorAll(".rr-amount")) {
    const line = amount.parentElement!;
    const item = amount.previousElementSibling!;
    line.classList.toggle("result-wrapped", amount.getBoundingClientRect().top >= item.getBoundingClientRect().bottom);
  }
}
