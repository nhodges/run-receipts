// Browser side of the live view. Bundled into one inline script by scripts/build.mjs.
import { foldReceipt } from "../extension/lib/fold.ts";
import { renderParts } from "../extension/lib/render.ts";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import { childIds } from "../extension/lib/collect.ts";
import type { SessionStream } from "../extension/lib/types.ts";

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
const streams = new Map<string, SessionStream>();
const following = new Set<string>();
const rendered = new Map<string, { el: HTMLLIElement; html: string; cls: string }>();
let scheduled = false;
let pinned = true;
let ended = new Set<string>();

body.addEventListener("scroll", () => {
  pinned = body.scrollTop + body.clientHeight >= body.scrollHeight - 24;
  if (pinned) jump.classList.remove("show");
});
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

function render() {
  const receipt = foldReceipt([...streams.values()], { agentName: cfg.agentName, narration: cfg.narration });
  // The root stream closing means the session ended; otherwise "Working" follows the open turn.
  if (ended.has(cfg.sessionId)) receipt.working = false;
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
}

async function follow(sessionId: string, attempt = 0): Promise<void> {
  if (following.has(sessionId) && attempt === 0) return;
  following.add(sessionId);
  const stream = streams.get(sessionId) ?? { sessionId, records: [] };
  streams.set(sessionId, stream);
  // A reconnect replays the session from the start; factsOf dedupes the repeated lines, so rows stay put.
  const url = `${cfg.base}/${encodeURIComponent(sessionId)}/stream${cfg.query}`;
  try {
    const res = await fetch(url, { headers: { accept: "application/x-ndjson" } });
    if (!res.ok || !res.body) throw new Error(`HTTP ${res.status}`);
    const reader = res.body.pipeThrough(new TextDecoderStream()).getReader();
    let buf = "";
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buf += value;
      const nl = buf.lastIndexOf("\n");
      if (nl < 0) continue;
      const recs = parseNdjson(buf.slice(0, nl));
      buf = buf.slice(nl + 1);
      for (const rec of recs) {
        if ((rec as any)?.$eve === "stream.ended") ended.add(sessionId);
        stream.records.push(rec);
        for (const child of childIds(rec)) void follow(child);
      }
      schedule();
    }
    // A clean close without eve's end marker (lease expiry, proxy timeout) is not the end of the run.
    if (!ended.has(sessionId)) throw new Error("stream closed early");
    schedule();
  } catch {
    if (attempt < 20 && !ended.has(sessionId)) setTimeout(() => void follow(sessionId, attempt + 1), Math.min(8000, 500 * 2 ** attempt));
  }
}

void follow(cfg.sessionId);
