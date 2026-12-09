import { esc, runStrip, tapeHead } from "./render.ts";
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
  /** Optional height cap for the scrolling tape, in px. Defaults to the available viewport. */
  maxHeight?: number;
}

/** The live view: the same renderer as the static receipt, fed by the session's event stream. */
export function renderLiveHtml(o: LivePageOptions): string {
  const base = o.base ?? "/eve/v1/receipts";
  const query = o.token ? `?token=${encodeURIComponent(o.token)}` : "";
  const config = { sessionId: o.sessionId, base, query, timeZone: o.timeZone, agentName: o.agentName, narration: o.narration };
  const maxH = o.maxHeight ? ` style="--rr-max:${o.maxHeight}px"` : "";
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
<div class="rr rr-live"${maxH}>
<section class="rr-tape" aria-label="Live run receipt">
<div class="rr-body" tabindex="0" role="region" aria-label="Run log">
<div class="rr-head-slot">${tapeHead()}</div>
<div class="rr-run-slot" hidden>${runStrip()}</div>
<div class="rr-status" role="alert" hidden></div>
<p class="rr-empty">Waiting for the first line…</p>
<ol class="rr-list"></ol>
<div class="rr-foot-slot"></div>
<div class="rr-end-slack" aria-hidden="true"></div>
<button type="button" class="rr-jump">Jump to latest ↓</button>
</div>
</section>
<div class="rr-tools"><button type="button" id="rr-theme" aria-pressed="false">Carbon copy</button><a class="rr-download" hidden href="${esc(`${base}/${encodeURIComponent(o.sessionId)}/receipt.html${query}`)}" download>Download snapshot</a></div>
<div class="rr-printer"><div class="rr-pbar"><span class="rr-led" aria-hidden="true"></span><span class="rr-pstate" role="status">Connecting…</span><span class="rr-pdoing"></span><span class="rr-pcount"></span></div></div>
</div>
<script type="application/json" id="rr-config">${scriptJson(config)}</script>
<script>${LIVE_JS}</script>
</body>
</html>
`;
}
