// Browser side of the live view. Bundled into one inline script by scripts/build.mjs.
// It renders receipts the server already folded and redacted (see extension/lib/live-feed.ts).
import { footHtml, joinAgentNames, lineCount, renderParts, runStatus, updateWrappedResults } from "../extension/lib/render.ts";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import { connectionView, headerStatus, isInstant, isRefusal, isSettling, printerFailure, refusalText, revealStep, SETTLE_MS, STAGGER_MS } from "../extension/lib/live-status.ts";
import type { Receipt } from "../extension/lib/types.ts";

interface LiveConfig {
  sessionId: string;
  base: string; // e.g. /eve/v1/receipts
  query: string; // e.g. ?token=... or ""
  timeZone?: string;
  agentName?: string;
  narration?: boolean;
}

const cfg: LiveConfig = JSON.parse(document.getElementById("rr-config")!.textContent!);
const root = document.querySelector<HTMLElement>(".rr")!;
const body = root.querySelector<HTMLElement>(".rr-body")!;
const list = root.querySelector<HTMLOListElement>(".rr-list")!;
const head = root.querySelector<HTMLElement>(".rr-head-slot")!;
const runSlot = root.querySelector<HTMLElement>(".rr-run-slot")!;
const runBar = runSlot.querySelector<HTMLElement>(".rr-run")!;
const runTitle = root.querySelector<HTMLElement>(".rr-run-title")!;
const runState = root.querySelector<HTMLElement>(".rr-run-state")!;
const foot = root.querySelector<HTMLElement>(".rr-foot-slot")!;
const slack = root.querySelector<HTMLElement>(".rr-end-slack")!;
const printer = root.querySelector<HTMLElement>(".rr-printer")!;
const state = printer.querySelector<HTMLElement>(".rr-pstate")!;
const doing = printer.querySelector<HTMLElement>(".rr-pdoing")!;
const count = printer.querySelector<HTMLElement>(".rr-pcount")!;
const statusEl = root.querySelector<HTMLElement>(".rr-status")!;
let jammed = false;
let reconnecting = false;
let visibleEvents = 0;
let receivedAt = 0;
let failure = "";
let lastFoot = "";
const themeBtn = document.getElementById("rr-theme");
themeBtn?.addEventListener("click", () => {
  const cur = root.getAttribute("data-theme");
  const dark = cur === "dark" || (cur !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  root.setAttribute("data-theme", dark ? "light" : "dark");
  themeBtn.setAttribute("aria-pressed", String(!dark));
});
const jump = root.querySelector<HTMLButtonElement>(".rr-jump")!;
const reduced = () => matchMedia("(prefers-reduced-motion: reduce)").matches;

interface Row { el: HTMLLIElement; gutter: string; main: string; cls: string; born: number }
let latest: Receipt | undefined;
let ended = false;
let firstSnapshot = true;
const rendered = new Map<string, Row>();
/** Entry ids on screen. A snapshot's new rows join one at a time (see revealStep). */
const shown = new Set<string>();
let lastReveal = -Infinity;
/** Start of the newest step’s print and settle period. */
let lastAppend: number | undefined;
let scheduled = false;
let pinned = true;
let followTop = 0;
const later = (ms: number) => window.setTimeout(schedule, ms);

body.addEventListener("scroll", () => {
  updateRunStrip();
  pinned = body.scrollTop >= followTop - 2;
  body.classList.toggle("is-snapped", Math.abs(body.scrollTop - followTop) <= 1);
  if (pinned) jump.classList.remove("show");
});
addEventListener("resize", () => {
  updateWrappedResults(list);
  if (pinned) scrollToEnd();
  else updateRunStrip();
});
const printerSize = new ResizeObserver(() => {
  body.style.setProperty("--rr-printer-height", `${printer.offsetHeight}px`);
  if (pinned) scrollToEnd();
});
printerSize.observe(printer);

function updateRunStrip(): void {
  const scrolledPastHead = body.getBoundingClientRect().top - head.getBoundingClientRect().bottom;
  runSlot.hidden = scrolledPastHead < 0;
  if (!runSlot.hidden) body.style.setProperty("--rr-run-height", `${runBar.offsetHeight}px`);
}

function scrollToEnd(): void {
  jump.classList.remove("show");
  body.classList.add("is-snapped");
  const bodyTop = body.getBoundingClientRect().top;
  const offset = (element: Element) => element.getBoundingClientRect().top - bodyTop + body.scrollTop;
  const finished = root.classList.contains("rr-settled");
  const blocks = [...list.querySelectorAll<HTMLLIElement>(":scope > li"), ...foot.querySelectorAll<HTMLElement>(
    ".rr-sum, .rr-foot dl > div, .rr-foot tr, .rr-grand, .rr-stamp, .rr-barcode, .rr-fine",
  )];
  const end = offset(slack) + parseFloat(getComputedStyle(body).paddingBottom);
  const naturalTop = Math.max(0, Math.ceil(end - body.clientHeight));

  // Leave room to scroll past a partial block while still showing the end of the tape.
  const tallest = blocks.reduce((height, block) => Math.max(height, block.offsetHeight), 0);
  slack.style.setProperty("--rr-end-slack", `${naturalTop > 0 ? tallest + 1 : 0}px`);
  body.scrollTop = naturalTop;
  updateRunStrip();

  let target = body.scrollTop;
  if (!runSlot.hidden) {
    const inset = parseFloat(getComputedStyle(body).scrollPaddingTop);
    const edge = target + inset;
    const partial = blocks.find((block) => offset(block) < edge && offset(block) + block.offsetHeight > edge);
    if (partial) {
      const reveal = Math.floor(offset(partial) - inset);
      const hide = Math.ceil(offset(partial) + partial.offsetHeight - inset);
      const last = list.lastElementChild as HTMLElement | null;
      const minimum = last ? offset(last) + last.offsetHeight + 16 - body.clientHeight : 0;
      const canReveal = !finished && reveal >= Math.max(0, minimum);
      const canHide = hide <= body.scrollHeight - body.clientHeight && (finished || partial !== last);
      if (canReveal && (!canHide || target - reveal <= hide - target)) target = reveal;
      else if (canHide) target = hide;
    }
  }
  if (finished) {
    // Make the snapped completion position the actual scroll limit, including on the first paint.
    slack.style.setProperty("--rr-end-slack", `${Math.max(0, target - naturalTop)}px`);
  }
  body.scrollTop = target;
  followTop = body.scrollTop;
  updateRunStrip();
}

// Keep newly opened failure details inside the visible tape.
body.addEventListener("toggle", (e) => {
  const d = e.target as HTMLElement;
  if (d instanceof HTMLDetailsElement && d.matches(".rr-more")) {
    if (pinned) scrollToEnd();
    else if (d.open) d.scrollIntoView({ block: "nearest" });
  }
}, true);
jump.addEventListener("click", () => {
  pinned = true;
  scrollToEnd();
  jump.classList.remove("show");
});
body.addEventListener("keydown", (e) => {
  if (e.target !== body) return;
  if (e.key === "ArrowDown") { body.scrollBy(0, 40); e.preventDefault(); }
  if (e.key === "ArrowUp") { body.scrollBy(0, -40); e.preventDefault(); }
  if (e.key === "End") { jump.click(); e.preventDefault(); }
});

function schedule() {
  if (scheduled) return;
  scheduled = true;
  requestAnimationFrame(() => {
    scheduled = false;
    render();
  });
}

function updateCount() {
  if (!latest || printer.hidden) return;
  const elapsed = Math.max(0, Math.floor((latest.totals.durationMs + performance.now() - receivedAt) / 1000));
  const time = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  count.textContent = `${lineCount(visibleEvents)} · ${time}${failure ? ` · ${failure}` : ""}`;
}
window.setInterval(updateCount, 1000);

function render() {
  const receipt = latest;
  if (!receipt) return;
  const now = performance.now();
  const motion = !reduced();

  // Which rows are on screen: a snapshot's new rows arrive one at a time.
  const step = revealStep(shown, receipt.entries.map((e) => e.id), firstSnapshot || !motion);
  let waiting = step.later;
  if (step.now.length && !firstSnapshot && motion && now - lastReveal < STAGGER_MS) {
    waiting += step.now.length;
    later(STAGGER_MS - (now - lastReveal) + 1);
  } else if (step.now.length) {
    for (const id of step.now) shown.add(id);
    lastReveal = now;
    const newest = receipt.entries.find((e) => e.id === step.now[step.now.length - 1]);
    if (!firstSnapshot && newest && !isInstant(newest.kind) && motion) lastAppend = now;
    if (step.later) later(STAGGER_MS + 1);
  }
  // Rows already there when the page opens are history, not steps in flight.
  const opening = firstSnapshot;
  firstSnapshot = false;
  const entries = receipt.entries.filter((e) => shown.has(e.id));
  const done = !receipt.working && waiting === 0;
  const visible: Receipt = waiting ? { ...receipt, working: true, entries } : receipt;

  visibleEvents = entries.filter((e) => e.kind !== "open").length;
  const active = entries.findLast((e) => e.status === "running" && e.kind !== "ask");
  const newest = entries.at(-1);
  failure = printerFailure(entries);
  const status = headerStatus({
    done,
    running: Boolean(active),
    msSinceAppend: lastAppend === undefined ? undefined : now - lastAppend,
  });
  const printing = !jammed && status.printing;
  const current = status.printing ? active ?? newest : newest;
  const name = receipt.agents.find((a) => a.id === current?.agent)?.name;
  const labels = current?.chips.map((item) => item.label) ?? [];
  const targets = current?.chips.every((item) => item.kind === "agent") ? joinAgentNames(labels) : labels.join(" ");
  const activity = current && [name, current.action, targets].filter(Boolean).join(" ");
  const label = jammed ? "Paper jam" : status.text;
  if (state.textContent !== label) state.textContent = label;
  doing.textContent = jammed ? (reconnecting ? "Reconnecting…" : "Connection closed") : activity ?? "";
  doing.title = doing.textContent;
  const justFinished = done && !root.classList.contains("rr-settled");
  printer.hidden = done;
  printer.classList.toggle("is-jammed", jammed);
  printer.classList.toggle("is-live", !jammed && !done);
  const printingChanged = root.classList.contains("rr-printing") !== printing;
  root.classList.toggle("rr-printing", printing);
  root.classList.toggle("rr-settled", done);
  updateCount();

  const parts = renderParts(visible, { timeZone: cfg.timeZone });
  const wasPinned = pinned;
  if (runTitle.textContent !== parts.title) runTitle.textContent = parts.title;
  const compactState = done ? runStatus(receipt) : jammed ? label : "Live";
  if (runState.textContent !== compactState) runState.textContent = compactState;
  root.style.setProperty("--rr-lane-spans", String(parts.laneSpans));
  const headChanged = head.innerHTML !== parts.head;
  if (headChanged) head.innerHTML = parts.head;
  const nextFoot = done ? footHtml(receipt, { timeZone: cfg.timeZone }, false) : "";
  const footChanged = lastFoot !== nextFoot;
  if (footChanged) foot.innerHTML = lastFoot = nextFoot;
  const keep = new Set(parts.rows.map((r) => r.key));
  for (const [k, v] of rendered) if (!keep.has(k)) { v.el.remove(); rendered.delete(k); }
  let prev: Element | null = null;
  let changed = headChanged || footChanged;
  for (const row of parts.rows) {
    let cur = rendered.get(row.key);
    const isNew = !cur;
    if (!cur) {
      const el = document.createElement("li");
      el.dataset.key = row.key;
      el.innerHTML = '<div class="rr-gutter"></div>';
      const animate = !opening && Boolean(row.entry);
      const settle = animate && motion && newest && newest.id === row.entry && !isInstant(newest.kind) && !done;
      cur = { el, gutter: "", main: "", cls: "", born: settle ? now : -Infinity };
      rendered.set(row.key, cur);
      changed = true;
      if (animate) {
        el.classList.add("enter");
        window.setTimeout(() => el.classList.remove("enter"), SETTLE_MS);
      }
      if (settle) later(SETTLE_MS + 1);
    }
    if (cur.gutter !== row.gutter) {
      cur.el.firstElementChild!.outerHTML = row.gutter;
      cur.gutter = row.gutter;
    }
    const cls = row.branch ? row.cls + " branch-arrival" : row.cls;
    const settling = !done && !isNew && !row.cls.includes("k-fork") && isSettling(now - cur.born);
    if (!settling) {
      if (cur.cls !== cls) {
        cur.el.className = cls + (cur.el.classList.contains("enter") ? " enter" : "");
        cur.cls = cls;
      }
      if (cur.main !== row.main) {
        // Preserve disclosure state across updates to the same line.
        const open = cur.el.querySelector("details")?.open;
        while (cur.el.children.length > 1) cur.el.lastElementChild!.remove();
        cur.el.insertAdjacentHTML("beforeend", row.main);
        cur.main = row.main;
        const detail = cur.el.querySelector("details");
        if (detail && open) detail.open = true;
        changed = true;
      }
    }
    const want: Element | null = prev ? prev.nextElementSibling : list.firstElementChild;
    if (want !== cur.el) list.insertBefore(cur.el, want);
    prev = cur.el;
  }
  const dl = document.querySelector<HTMLAnchorElement>(".rr-download");
  if (dl) {
    dl.textContent = done ? "Download receipt" : "Download snapshot";
    dl.hidden = false;
  }
  const empty = root.querySelector<HTMLElement>(".rr-empty");
  if (empty) empty.hidden = parts.rows.length > 0;
  if (changed || printingChanged) updateWrappedResults(list);
  if (justFinished || (wasPinned && (changed || printingChanged))) scrollToEnd();
  else {
    updateRunStrip();
    if (!wasPinned && step.now.length) jump.classList.add("show");
  }
}

function connectionStatus(text: string, retry = false): void {
  statusEl.textContent = text;
  statusEl.hidden = !text;
  reconnecting = retry;
  if (latest) schedule();
  else {
    state.textContent = jammed ? "Paper jam" : "Waiting";
    runState.textContent = state.textContent;
    doing.textContent = jammed && retry ? "Reconnecting…" : "";
    printer.classList.toggle("is-jammed", jammed);
  }
}

class Refused extends Error {}

async function follow(attempt = 0): Promise<void> {
  // Each line is a whole receipt, so a reconnect just picks up the latest state.
  const url = `${cfg.base}/${encodeURIComponent(cfg.sessionId)}/live${cfg.query}`;
  try {
    const res = await fetch(url, { headers: { accept: "application/x-ndjson" } });
    // A 4xx (bad id, no access, a sub-agent session) will not change on retry: say so and stop.
    if (isRefusal(res.status)) throw new Refused(refusalText(res.status, await res.text().catch(() => "")));
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    if (!latest && !jammed) connectionStatus("");
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const nl = buf.lastIndexOf("\n");
      if (nl < 0) continue;
      const lines = parseNdjson(buf.slice(0, nl)) as Array<{ receipt?: Receipt; ended?: boolean }>;
      buf = buf.slice(nl + 1);
      const snap = lines.filter((l) => l?.receipt).pop();
      if (snap) {
        jammed = false;
        latest = snap.receipt;
        receivedAt = performance.now();
        connectionStatus("");
        ended ||= Boolean(snap.ended);
        attempt = 0;
      }
    }
    // A clean close without the end of the run (lease expiry, proxy timeout) is not the end: reconnect.
    if (!ended && latest?.working !== false) throw new Error("stream closed early");
  } catch (err) {
    if (ended) return;
    const v = connectionView({ attempt, hasRows: Boolean(latest?.entries.length), refusal: err instanceof Refused ? err.message : undefined });
    jammed = true;
    connectionStatus(v.text, v.retryInMs !== undefined);
    if (v.retryInMs !== undefined) setTimeout(() => void follow(attempt + 1), v.retryInMs);
  }
}

void follow();
