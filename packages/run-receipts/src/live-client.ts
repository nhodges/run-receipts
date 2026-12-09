// Browser side of the live view. Bundled into one inline script by scripts/build.mjs.
// It renders receipts the server already folded and redacted (see extension/lib/live-feed.ts).
import { renderParts } from "../extension/lib/render.ts";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import { arrivesWorking, connectionView, DOT_MS, headerStatus, isInstant, isRefusal, isSettling, refusalText, revealStep, SETTLE_MS, STAGGER_MS, THUMB_IDLE_MS, thumbBox, thumbVisible } from "../extension/lib/live-status.ts";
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
const foot = root.querySelector<HTMLElement>(".rr-foot-slot")!;
const thumb = root.querySelector<HTMLElement>(".rr-thumb")!;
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

const SCROLL_MS = 200;
/** Classes the page adds to a row on top of the renderer's: the entrance, the dot not shown yet, a step in flight. */
const STATE = ["enter", "pre", "working"];

interface Row { el: HTMLLIElement; gutter: string; dot: string; main: string; cls: string; born: number }
let latest: Receipt | undefined;
let ended = false;
let firstSnapshot = true;
const rendered = new Map<string, Row>();
/** Entry ids on screen. A snapshot's new rows join one at a time (see revealStep). */
const shown = new Set<string>();
let lastReveal = -Infinity;
/** When the last non-instant row appeared: the header says "Working" for SETTLE_MS after it. */
let lastAppend: number | undefined;
let scheduled = false;
let pinned = true;
let tween = 0;
const later = (ms: number) => window.setTimeout(schedule, ms);

/** Fade the log's top edge only when rows are hidden above it, and size the scroll thumb. */
function edges() {
  body.toggleAttribute("data-top", body.scrollTop > 2);
  const box = thumbBox(body.clientHeight, body.scrollHeight, body.scrollTop);
  thumb.hidden = !box;
  if (box) {
    thumb.style.height = `${box.height}px`;
    thumb.style.top = `${body.offsetTop + box.top}px`;
  }
}

/** The thumb appears while the log moves (or is dragged) and fades out once it has been still for a moment. */
let lastScroll: number | undefined;
let dragging = false;
let thumbTimer = 0;
function showThumb(moved = true) {
  if (moved) lastScroll = performance.now();
  const since = lastScroll === undefined ? undefined : performance.now() - lastScroll;
  thumb.classList.toggle("show", thumbVisible(since, dragging));
  clearTimeout(thumbTimer);
  if (!dragging && since !== undefined && since < THUMB_IDLE_MS) thumbTimer = window.setTimeout(() => showThumb(false), THUMB_IDLE_MS - since + 1);
}
body.addEventListener("scroll", () => {
  if (!tween) {
    pinned = body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
    if (pinned) jump.classList.remove("show");
  }
  edges();
  showThumb();
});
// The reader's own scrolling always wins over a scroll in progress.
for (const type of ["wheel", "touchstart", "pointerdown"] as const) body.addEventListener(type, () => { tween = 0; }, { passive: true });
thumb.addEventListener("pointerdown", (e) => {
  tween = 0;
  const startY = e.clientY;
  const startTop = body.scrollTop;
  const over = body.scrollHeight - body.clientHeight;
  const travel = thumbBox(body.clientHeight, body.scrollHeight, startTop)?.travel ?? 0;
  thumb.setPointerCapture(e.pointerId);
  dragging = true;
  showThumb();
  const move = (m: PointerEvent) => { body.scrollTop = startTop + ((m.clientY - startY) / Math.max(1, travel)) * over; };
  const up = () => {
    dragging = false;
    showThumb();
    thumb.removeEventListener("pointermove", move);
    thumb.removeEventListener("pointerup", up);
    thumb.removeEventListener("pointercancel", up);
  };
  thumb.addEventListener("pointermove", move);
  thumb.addEventListener("pointerup", up);
  thumb.addEventListener("pointercancel", up);
  e.preventDefault();
});
addEventListener("resize", () => {
  if (pinned) body.scrollTop = body.scrollHeight;
  edges();
});

/** Bring the newest row into view: a short ease-in-out scroll, or a jump when motion is reduced. True when it animates. */
function scrollToEnd(): boolean {
  const from = body.scrollTop;
  const dist = body.scrollHeight - body.clientHeight - from;
  if (dist < 1) return false;
  if (reduced()) {
    body.scrollTop = from + dist;
    return false;
  }
  const id = ++tween;
  const t0 = performance.now();
  const step = (now: number) => {
    if (tween !== id) return;
    const p = Math.min(1, Math.max(0, now - t0) / SCROLL_MS);
    const e = p < 0.5 ? 2 * p * p : 1 - (-2 * p + 2) ** 2 / 2;
    // Follow the real bottom: the log can still grow while the scroll runs.
    body.scrollTop = from + (body.scrollHeight - body.clientHeight - from) * e;
    if (p < 1) requestAnimationFrame(step);
    else {
      tween = 0;
      edges();
    }
  };
  requestAnimationFrame(step);
  return true;
}

// Opening a failed row's details keeps what it reveals in view instead of under the card's edge.
body.addEventListener("toggle", (e) => {
  const d = e.target as HTMLElement;
  if (d instanceof HTMLDetailsElement && d.open) { d.style.scrollMarginBottom = "24px"; d.scrollIntoView({ block: "nearest" }); }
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

/** Draw the stretch of rail that leads to a new row, top to bottom, ahead of its dot. */
function drawRail(key: string, delay: number) {
  const segs = [...list.querySelectorAll<SVGGeometryElement>(`[data-seg="${CSS.escape(key)}"]`)];
  const lens = segs.map((s) => {
    try { return s.getTotalLength(); } catch { return 0; }
  });
  const total = lens.reduce((a, b) => a + b, 0);
  if (!total) return;
  // Done just before the dot shows up at DOT_MS.
  const duration = Math.min(DOT_MS - 50, Math.max(120, total * 4.5));
  let at = delay + 40;
  segs.forEach((seg, i) => {
    const len = lens[i]!;
    if (!len) return;
    const d = (len / total) * duration;
    seg.style.strokeDasharray = `${len} ${len + 4}`;
    const anim = seg.animate([{ strokeDashoffset: len + 2 }, { strokeDashoffset: 0 }], { duration: d, delay: at, easing: "linear", fill: "backwards" });
    anim.onfinish = () => { seg.style.strokeDasharray = ""; };
    at += d;
  });
}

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
    if (newest && !isInstant(newest.kind) && !firstSnapshot) lastAppend = now;
    if (step.later) later(STAGGER_MS + 1);
  }
  // Rows already there when the page opens are history, not steps in flight.
  const opening = firstSnapshot;
  firstSnapshot = false;
  const entries = receipt.entries.filter((e) => shown.has(e.id));
  const done = !receipt.working && waiting === 0;
  const visible: Receipt = waiting ? { ...receipt, entries } : receipt;

  const status = headerStatus({
    events: entries.filter((e) => e.kind !== "open").length,
    done,
    running: entries.some((e) => e.status === "running" && e.kind !== "ask"),
    msSinceAppend: lastAppend === undefined ? undefined : now - lastAppend,
  });
  if (status.working && lastAppend !== undefined && now - lastAppend < SETTLE_MS) later(SETTLE_MS - (now - lastAppend) + 1);

  const parts = renderParts(visible, { timeZone: cfg.timeZone, footOpen: false, status });
  const wasPinned = pinned;
  root.style.setProperty("--rr-gutter", `${parts.gutterWidth}px`);
  if (head.innerHTML !== parts.head) head.innerHTML = parts.head;
  // The totals appear once the run is over, below the card.
  const nextFoot = done ? parts.foot : "";
  if (lastFoot !== nextFoot) foot.innerHTML = lastFoot = nextFoot;
  const kinds = new Map(receipt.entries.map((e) => [e.id, e.kind]));
  const keep = new Set(parts.rows.map((r) => r.key));
  for (const [k, v] of rendered) if (!keep.has(k)) { v.el.remove(); rendered.delete(k); }
  let prev: Element | null = null;
  const fresh: Row[] = [];
  const freshKeys: string[] = [];
  for (const row of parts.rows) {
    let cur = rendered.get(row.key);
    const isNew = !cur;
    if (!cur) {
      const el = document.createElement("li");
      el.dataset.key = row.key;
      el.innerHTML = '<div class="rr-gutter"></div>';
      cur = { el, gutter: "", dot: "", main: "", cls: "", born: motion ? now : -Infinity };
      rendered.set(row.key, cur);
      if (motion) {
        fresh.push(cur);
        if (row.entry) freshKeys.push(row.key);
      }
    }
    const row0 = cur;
    // A row that just arrived keeps its look until it settles: its own updates (running → done, a failure's red dot
    // and badge) wait for that and then land together, in the frame the header stops saying "Working".
    const settling = !isNew && isSettling(now - row0.born);
    if (settling) later(SETTLE_MS - (now - row0.born) + 1);
    // The rail is always current (rows arriving below extend it); only the dot's own look waits.
    const dot = settling ? row0.dot : row.dot;
    const gutter = dot === row.dot ? row.gutter : row.gutter.replace(row.dot, dot);
    if (row0.gutter !== gutter) {
      const before = motion && !isNew && row0.dot !== dot ? row0.el.querySelector(".rr-dot")?.getAttribute("class") : undefined;
      row0.el.firstElementChild!.outerHTML = gutter;
      row0.gutter = gutter;
      row0.dot = dot;
      const el = before ? row0.el.querySelector(".rr-dot") : null;
      const after = el?.getAttribute("class");
      if (el && after && after !== before) {
        // The gutter is new markup: start the dot from its old colour so the change is a short cross-fade, not a cut.
        el.setAttribute("class", before!);
        void getComputedStyle(el).fill;
        el.setAttribute("class", after);
      }
    }
    if (!settling) {
      const had = STATE.filter((c) => row0.el.classList.contains(c));
      // Once settled, the arrival look ends here: the same frame as everything that waited for it.
      const state = isNew
        ? (motion ? ["enter", "pre", ...(row.entry && !opening && arrivesWorking(kinds.get(row.entry) ?? "", done) ? ["working"] : [])] : [])
        : had.filter((c) => c === "pre");
      if (row0.cls !== row.cls || state.length !== had.length) {
        row0.el.className = [row.cls, ...state].join(" ");
        row0.cls = row.cls;
      }
      if (row0.main !== row.main) {
        // Keep disclosures the reader opened (a failed row's details) open across re-renders.
        const open = [...row0.el.querySelectorAll("details")].map((d) => (d as HTMLDetailsElement).open);
        while (row0.el.children.length > 1) row0.el.lastElementChild!.remove();
        row0.el.insertAdjacentHTML("beforeend", row.main);
        row0.main = row.main;
        row0.el.querySelectorAll("details").forEach((d, i) => { if (open[i]) (d as HTMLDetailsElement).open = true; });
      }
    }
    const want: Element | null = prev ? prev.nextElementSibling : list.firstElementChild;
    if (want !== row0.el) list.insertBefore(row0.el, want);
    prev = row0.el;
  }
  const dl = document.querySelector<HTMLAnchorElement>(".rr-download");
  if (dl) {
    dl.textContent = done ? "Download receipt" : "Download snapshot";
    dl.hidden = false;
  }
  const empty = root.querySelector<HTMLElement>(".rr-empty");
  if (empty) empty.hidden = parts.rows.length > 0;
  // A new row comes in while the log scrolls to it, not after.
  if (wasPinned) scrollToEnd();
  else if (fresh.length) jump.classList.add("show");
  for (const r of fresh) window.setTimeout(() => r.el.classList.remove("pre"), DOT_MS);
  // Rows drop their arrival look in render(), the frame they settle.
  if (fresh.length) later(SETTLE_MS + 1);
  for (const key of freshKeys) drawRail(key, 0);
  edges();
}

const statusEl = root.querySelector<HTMLElement>(".rr-status")!;
const countEl = () => root.querySelector<HTMLElement>(".rr-count");

/** A visible connection message above the log, whether or not rows have arrived. Empty text hides it. */
function status(text: string, tone: "info" | "warn" | "bad" = "info"): void {
  statusEl.textContent = text;
  statusEl.className = `rr-status ${tone}`;
  statusEl.hidden = !text;
  const empty = root.querySelector<HTMLElement>(".rr-empty");
  if (empty) empty.hidden = Boolean(text) || Boolean(latest && latest.entries.length);
  // A dead connection is not "Working": say what the page knows.
  if (tone === "bad") {
    const c = countEl();
    if (c) { c.textContent = latest ? "Disconnected" : "Unavailable"; c.classList.remove("is-working"); }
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
    if (!latest) { const c = countEl(); if (c) c.textContent = "Waiting for activity…"; }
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
        if (!statusEl.hidden) status("");
        latest = snap.receipt;
        ended ||= Boolean(snap.ended);
        attempt = 0;
        schedule();
      }
    }
    // A clean close without the end of the run (lease expiry, proxy timeout) is not the end: reconnect.
    if (!ended && latest?.working !== false) throw new Error("stream closed early");
  } catch (err) {
    if (ended) return;
    const v = connectionView({ attempt, hasRows: Boolean(latest?.entries.length), refusal: err instanceof Refused ? err.message : undefined });
    if (v.text) status(v.text, v.tone);
    if (v.retryInMs !== undefined) setTimeout(() => void follow(attempt + 1), v.retryInMs);
  }
}

void follow();
