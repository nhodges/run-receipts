// Browser side of the live view. Bundled into one inline script by scripts/build.mjs.
// It renders receipts the server already folded and redacted (see extension/lib/live-feed.ts).
import { renderParts } from "../extension/lib/render.ts";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import { connectionView, headerStatus, isInstant, isRefusal, refusalText, revealStep, SETTLE_MS, STAGGER_MS } from "../extension/lib/live-status.ts";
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

/** How long a row keeps its "just arrived" look (halo, flickering mark); its dot shows up DOT_MS in. */
const FRESH_MS = 700;
const DOT_MS = 300;
const SCROLL_MS = 200;

interface Row { el: HTMLLIElement; gutter: string; main: string; cls: string; born: number }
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
  const over = body.scrollHeight - body.clientHeight;
  thumb.hidden = over < 2;
  if (over >= 2) {
    const track = body.clientHeight - 8;
    const h = Math.max(24, (body.clientHeight / body.scrollHeight) * track);
    thumb.style.height = `${h}px`;
    thumb.style.top = `${body.offsetTop + 4 + (body.scrollTop / over) * (track - h)}px`;
  }
}
body.addEventListener("scroll", () => {
  if (!tween) {
    pinned = body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
    if (pinned) jump.classList.remove("show");
  }
  edges();
});
// The reader's own scrolling always wins over a scroll in progress.
for (const type of ["wheel", "touchstart", "pointerdown"] as const) body.addEventListener(type, () => { tween = 0; }, { passive: true });
thumb.addEventListener("pointerdown", (e) => {
  tween = 0;
  const startY = e.clientY;
  const startTop = body.scrollTop;
  const over = body.scrollHeight - body.clientHeight;
  const travel = body.clientHeight - 8 - thumb.offsetHeight;
  thumb.setPointerCapture(e.pointerId);
  const move = (m: PointerEvent) => { body.scrollTop = startTop + ((m.clientY - startY) / Math.max(1, travel)) * over; };
  const up = () => {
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
  const duration = Math.min(DOT_MS - 70, Math.max(150, total * 4.5));
  let at = delay + 60;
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
      cur = { el, gutter: "", main: "", cls: "", born: motion ? now : -Infinity };
      rendered.set(row.key, cur);
      if (motion) {
        fresh.push(cur);
        if (row.entry) freshKeys.push(row.key);
      }
    }
    const row0 = cur;
    // A row that just arrived keeps its look until it settles; its own updates (running → done) wait for that.
    const settling = !isNew && now - row0.born < FRESH_MS;
    if (settling) later(FRESH_MS - (now - row0.born) + 1);
    if (row0.gutter !== row.gutter) {
      row0.el.firstElementChild!.outerHTML = row.gutter;
      row0.gutter = row.gutter;
    }
    if (!settling) {
      if (row0.cls !== row.cls) {
        const state = isNew ? (motion ? ["enter", "pre"] : []) : ["enter", "pre"].filter((c) => row0.el.classList.contains(c));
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
  let delay = 0;
  if (wasPinned) {
    // When the card is full the log scrolls first, then the row comes in.
    if (scrollToEnd() && fresh.length) delay = SCROLL_MS * 0.6;
  } else if (fresh.length) jump.classList.add("show");
  for (const r of fresh) {
    r.el.style.setProperty("--rr-delay", `${delay}ms`);
    r.born = now + delay;
    window.setTimeout(() => r.el.classList.remove("pre"), delay + DOT_MS);
    window.setTimeout(() => {
      r.el.classList.remove("enter");
      r.el.style.removeProperty("--rr-delay");
    }, delay + FRESH_MS);
  }
  for (const key of freshKeys) drawRail(key, delay);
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
