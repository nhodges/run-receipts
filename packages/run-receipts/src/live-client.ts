// Browser side of the live view. Bundled into one inline script by scripts/build.mjs.
// It renders receipts the server already folded and redacted (see extension/lib/live-feed.ts).
import { footHtml, lineCount, renderParts } from "../extension/lib/render.ts";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import { connectionView, headerStatus, isInstant, isRefusal, isSettling, refusalText, revealStep, SETTLE_MS, STAGGER_MS } from "../extension/lib/live-status.ts";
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
const tape = root.querySelector<HTMLElement>(".rr-tape")!;
const body = root.querySelector<HTMLElement>(".rr-body")!;
const list = root.querySelector<HTMLOListElement>(".rr-list")!;
const head = root.querySelector<HTMLElement>(".rr-head-slot")!;
const foot = root.querySelector<HTMLElement>(".rr-foot-slot")!;
const printer = root.querySelector<HTMLElement>(".rr-printer")!;
const state = printer.querySelector<HTMLElement>(".rr-pstate")!;
const doing = printer.querySelector<HTMLElement>(".rr-pdoing")!;
const count = printer.querySelector<HTMLElement>(".rr-pcount")!;
const statusEl = root.querySelector<HTMLElement>(".rr-status")!;
let jammed = false;
let reconnecting = false;
let visibleEvents = 0;
let receivedAt = 0;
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

const FEED_MS = 160;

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
let tween = 0;
let scrollId = 0;
const later = (ms: number) => window.setTimeout(schedule, ms);

body.addEventListener("scroll", () => {
  if (!tween) {
    pinned = body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
    if (pinned) jump.classList.remove("show");
  }
});
// The reader's own scrolling always wins over a scroll in progress.
for (const type of ["wheel", "touchstart", "pointerdown"] as const) body.addEventListener(type, () => { tween = 0; }, { passive: true });
addEventListener("resize", () => {
  if (pinned) body.scrollTop = body.scrollHeight;
});

/** Feed the tape in three steps, or jump straight to the end with reduced motion. */
function scrollToEnd(): boolean {
  const from = body.scrollTop;
  const dist = body.scrollHeight - body.clientHeight - from;
  if (dist < 1) return false;
  if (reduced()) {
    body.scrollTop = from + dist;
    return false;
  }
  const id = tween = ++scrollId;
  const t0 = performance.now();
  const step = (now: number) => {
    if (tween !== id) return;
    const p = Math.min(1, Math.max(0, now - t0) / FEED_MS);
    const feed = Math.floor(p * 3) / 3;
    // Follow the real bottom: the log can still grow while the scroll runs.
    body.scrollTop = from + (body.scrollHeight - body.clientHeight - from) * feed;
    if (p < 1) requestAnimationFrame(step);
    else {
      tween = 0;
    }
  };
  requestAnimationFrame(step);
  return true;
}

// Keep newly opened failure details inside the visible tape.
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

function updateCount() {
  if (!latest || printer.hidden) return;
  const elapsed = Math.max(0, Math.floor((latest.totals.durationMs + performance.now() - receivedAt) / 1000));
  const time = `${Math.floor(elapsed / 60)}:${String(elapsed % 60).padStart(2, "0")}`;
  count.textContent = `${lineCount(visibleEvents)} · ${time}`;
}
window.setInterval(updateCount, 1000);

function render() {
  const receipt = latest;
  if (!receipt) return;
  const previousHeight = tape.offsetHeight;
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
  const status = headerStatus({
    events: visibleEvents,
    done,
    running: Boolean(active),
    msSinceAppend: lastAppend === undefined ? undefined : now - lastAppend,
  });
  const printing = !jammed && status.printing;
  const current = status.printing ? active ?? newest : newest;
  const name = receipt.agents.find((a) => a.id === current?.agent)?.name;
  const activity = current && [name, current.action, ...current.chips.map((item) => item.label)].filter(Boolean).join(" ");
  const label = jammed ? "Paper jam" : status.text;
  if (state.textContent !== label) state.textContent = label;
  doing.textContent = jammed ? (reconnecting ? "Reconnecting…" : "Connection closed") : activity ?? "";
  doing.title = doing.textContent;
  printer.hidden = done;
  printer.classList.toggle("is-printing", printing);
  printer.classList.toggle("is-jammed", jammed);
  root.classList.toggle("rr-printing", printing);
  root.classList.toggle("rr-settled", done);
  updateCount();

  const parts = renderParts(visible, { timeZone: cfg.timeZone });
  const wasPinned = pinned;
  root.style.setProperty("--rr-gutter", `${parts.gutterWidth}px`);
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
    const settling = !done && !isNew && isSettling(now - cur.born);
    if (!settling) {
      if (cur.cls !== row.cls) {
        cur.el.className = row.cls + (cur.el.classList.contains("enter") ? " enter" : "");
        cur.cls = row.cls;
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
  if (wasPinned && changed) {
    const scrolling = scrollToEnd();
    const growth = tape.offsetHeight - previousHeight;
    if (!scrolling && motion && growth > 0 && step.now.length && !opening && !done) {
      tape.animate([{ transform: `translateY(${Math.min(growth, 28)}px)` }, { transform: "none" }], {
        duration: FEED_MS,
        easing: "steps(3, end)",
      });
    }
  } else if (!wasPinned && step.now.length) {
    jump.classList.add("show");
  }
}

function connectionStatus(text: string, retry = false): void {
  statusEl.textContent = text;
  statusEl.hidden = !text;
  reconnecting = retry;
  if (latest) schedule();
  else {
    state.textContent = jammed ? "Paper jam" : "Waiting";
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
