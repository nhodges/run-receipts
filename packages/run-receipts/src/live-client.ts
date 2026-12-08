// Browser side of the live view. Bundled into one inline script by scripts/build.mjs.
// It renders receipts the server already folded and redacted (see extension/lib/live-feed.ts).
import { renderParts } from "../extension/lib/render.ts";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import { connectionView, isRefusal, refusalText } from "../extension/lib/live-status.ts";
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
let lastFoot = "";
const themeBtn = document.getElementById("rr-theme");
themeBtn?.addEventListener("click", () => {
  const cur = root.getAttribute("data-theme");
  const dark = cur === "dark" || (cur !== "light" && matchMedia("(prefers-color-scheme: dark)").matches);
  root.setAttribute("data-theme", dark ? "light" : "dark");
  themeBtn.setAttribute("aria-pressed", String(!dark));
});
const jump = root.querySelector<HTMLButtonElement>(".rr-jump")!;
let latest: Receipt | undefined;
let ended = false;
const rendered = new Map<string, { el: HTMLLIElement; html: string; cls: string }>();
let scheduled = false;
let pinned = true;

/** Fade the log's edges only where there is more to scroll to (never over the newest row at the bottom). */
function edges() {
  body.toggleAttribute("data-top", body.scrollTop > 2);
  body.toggleAttribute("data-below", body.scrollHeight - body.scrollTop - body.clientHeight > 12);
}
body.addEventListener("scroll", () => {
  pinned = body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
  if (pinned) jump.classList.remove("show");
  edges();
});
// Opening a "Failing tests" disclosure keeps what it reveals in view instead of under the fade.
body.addEventListener("toggle", (e) => {
  const d = e.target as HTMLElement;
  if (d instanceof HTMLDetailsElement && d.open) { d.style.scrollMarginBottom = "32px"; d.scrollIntoView({ block: "nearest" }); }
}, true);
jump.addEventListener("click", () => {
  pinned = true;
  body.scrollTo({ top: body.scrollHeight, behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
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

// Opening or closing the totals changes the room left for rows; stay at the newest row if we were there.
foot.addEventListener("toggle", () => { if (pinned) body.scrollTop = body.scrollHeight; }, true);

function render() {
  const receipt = latest;
  if (!receipt) return;
  const fresh = new Set<string>();
  const parts0 = renderParts(receipt, { timeZone: cfg.timeZone, footOpen: false });
  for (const r of parts0.rows) if (!rendered.has(r.key)) fresh.add(r.key);
  const parts = fresh.size ? renderParts(receipt, { timeZone: cfg.timeZone, footOpen: false }, fresh) : parts0;
  const wasPinned = pinned;
  root.style.setProperty("--rr-gutter", `${parts.gutterWidth}px`);
  if (head.innerHTML !== parts.head) head.innerHTML = parts.head;
  const nextFoot = receipt.working ? "" : parts.foot;
  if (lastFoot !== nextFoot) foot.innerHTML = lastFoot = nextFoot;
  const keep = new Set(parts.rows.map((r) => r.key));
  for (const [k, v] of rendered) if (!keep.has(k)) { v.el.remove(); rendered.delete(k); }
  let prev: Element | null = null;
  for (const row of parts.rows) {
    let cur = rendered.get(row.key);
    if (!cur) {
      const el = document.createElement("li");
      el.dataset.key = row.key;
      cur = { el, html: "", cls: "" };
      rendered.set(row.key, cur);
      el.className = row.cls + (matchMedia("(prefers-reduced-motion: reduce)").matches ? "" : " enter");
      el.addEventListener("animationend", () => el.classList.remove("enter"), { once: true });
    } else if (cur.cls !== row.cls) {
      cur.el.className = row.cls + (cur.el.classList.contains("enter") ? " enter" : "");
    }
    cur.cls = row.cls;
    if (cur.html !== row.html) {
      // Keep disclosures the reader opened (e.g. "Failing tests") open across re-renders.
      const open = [...cur.el.querySelectorAll("details")].map((d) => (d as HTMLDetailsElement).open);
      cur.el.innerHTML = row.html;
      cur.html = row.html;
      cur.el.querySelectorAll("details").forEach((d, i) => { if (open[i]) (d as HTMLDetailsElement).open = true; });
    }
    const want: Element | null = prev ? prev.nextElementSibling : list.firstElementChild;
    if (want !== cur.el) list.insertBefore(cur.el, want);
    prev = cur.el;
  }
  const dl = document.querySelector<HTMLAnchorElement>(".rr-download");
  if (dl) dl.textContent = receipt.working ? "Download snapshot" : "Download receipt";
  const empty = root.querySelector<HTMLElement>(".rr-empty");
  if (empty) empty.hidden = parts.rows.length > 0;
  if (wasPinned) body.scrollTop = body.scrollHeight;
  else if (fresh.size) jump.classList.add("show");
  edges();
  const dl2 = document.querySelector<HTMLAnchorElement>(".rr-download");
  if (dl2) dl2.hidden = false;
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
