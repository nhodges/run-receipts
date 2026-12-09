import { esc, gutterWidthFor } from "./render.ts";
import { scriptJson } from "./html.ts";
import { RECEIPT_CSS } from "./styles.ts";
import { LIVE_JS } from "./live-bundle.generated.ts";

export interface LivePageOptions {
  sessionId: string;
  base?: string;
  token?: string;
  timeZone?: string;
  agentName?: string;
  narration?: boolean;
  /** Height the card grows to before the log scrolls inside it, in px. Default 482. */
  maxHeight?: number;
}

/** The live view: the same renderer as the static receipt, fed by the session's event stream. */
export function renderLiveHtml(o: LivePageOptions): string {
  const base = o.base ?? "/eve/v1/receipts";
  const query = o.token ? `?token=${encodeURIComponent(o.token)}` : "";
  const config = { sessionId: o.sessionId, base, query, timeZone: o.timeZone, agentName: o.agentName, narration: o.narration };
  const maxH = o.maxHeight ?? 482;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; connect-src 'self'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<title>Live run receipt — ${esc(o.sessionId)}</title>
<style>${RECEIPT_CSS}</style>
</head>
<body class="rr-page">
<div class="rr rr-fade rr-live" style="--rr-max:${maxH}px;--rr-gutter:${gutterWidthFor(1)}px">
<section class="rr-card" aria-label="Agent activity">
<div class="rr-head-slot"><header class="rr-head"><h1>Activity</h1><span class="rr-task"></span><span class="rr-count" role="status" aria-live="polite">Connecting…</span></header></div>
<div class="rr-status" role="alert" hidden></div>
<div class="rr-body" tabindex="0" role="region" aria-label="Activity log"><p class="rr-empty">Waiting for the first event…</p><ol class="rr-list"></ol><button type="button" class="rr-jump">Jump to latest ↓</button></div>
<div class="rr-thumb" aria-hidden="true" hidden></div>
</section>
<div class="rr-foot-slot"></div>
<div class="rr-tools"><button type="button" id="rr-theme" aria-pressed="false">Toggle theme</button><a class="rr-download" hidden href="${esc(`${base}/${encodeURIComponent(o.sessionId)}/receipt.html${query}`)}" download>Download snapshot</a></div>
</div>
<script type="application/json" id="rr-config">${scriptJson(config)}</script>
<script>${LIVE_JS}</script>
</body>
</html>
`;
}
