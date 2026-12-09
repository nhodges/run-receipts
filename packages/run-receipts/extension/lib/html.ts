import type { Receipt } from "./types.ts";
import { esc, footHtml, renderParts, rowsHtml, updateWrappedResults, type RenderOptions } from "./render.ts";
import { renderTranscript } from "./text.ts";
import { RECEIPT_CSS } from "./styles.ts";

export interface HtmlOptions extends RenderOptions {
  theme?: "auto" | "light" | "dark";
  /** Max height of the scrolling log in px; 0 = no cap (full page). Default 0 for static receipts. */
  maxHeight?: number;
}

/** JSON that is safe to put inside a <script> element. */
export const scriptJson = (v: unknown) => JSON.stringify(v).replace(/</g, "\\u003c").replace(/\u2028/g, "\\u2028").replace(/\u2029/g, "\\u2029");

/** Progressive enhancement for the static receipt: theme toggle, replay, keyboard scroll. Works without it. */
const ENHANCE_JS = String.raw`(function(){
var updateWrappedResults=${updateWrappedResults.toString()};
var root=document.querySelector('.rr'),body=root.querySelector('.rr-body'),list=root.querySelector('.rr-list');
if(list){updateWrappedResults(list);window.addEventListener("resize",function(){updateWrappedResults(list);});}
var tools=document.querySelector('.rr-tools');tools.hidden=false;
var theme=document.getElementById('rr-theme');
theme.addEventListener('click',function(){var dark=root.getAttribute('data-theme')==='dark'||(root.getAttribute('data-theme')!=='light'&&matchMedia('(prefers-color-scheme: dark)').matches);root.setAttribute('data-theme',dark?'light':'dark');theme.setAttribute('aria-pressed',String(!dark));});
var replay=document.getElementById('rr-replay'),timer=null,foot=root.querySelector('.rr-foot');
if(!list)replay.disabled=true;
replay.addEventListener('click',function(){
  var rows=Array.from(list.children);
  var reduce=matchMedia('(prefers-reduced-motion: reduce)').matches;
  clearTimeout(timer);rows.forEach(function(r){r.hidden=true;r.classList.remove('enter');});
  foot.hidden=true;root.classList.remove('rr-finished');root.classList.add('rr-printing');
  var i=0;
  (function next(){
    if(i)rows[i-1].classList.remove('enter');
    if(i>=rows.length){foot.hidden=false;root.classList.remove('rr-printing');if(foot.querySelector('.rr-stamp'))root.classList.add('rr-finished');return;}
    var r=rows[i++];r.hidden=false;r.classList.add('enter');updateWrappedResults(list);
    body.scrollTop=body.scrollHeight;
    timer=setTimeout(next,reduce?0:(r.classList.contains('rr-phase')?180:520));
  })();
});
body.addEventListener('keydown',function(e){if(e.target!==body)return;if(e.key==='ArrowDown'){body.scrollBy(0,40);e.preventDefault();}if(e.key==='ArrowUp'){body.scrollBy(0,-40);e.preventDefault();}});
})();`;

/** A complete, self-contained HTML receipt. Loads nothing from the network (enforced by its CSP). */
export function renderReceiptHtml(receipt: Receipt, opts: HtmlOptions = {}): string {
  const parts = renderParts(receipt, opts, true);
  const theme = opts.theme && opts.theme !== "auto" ? ` data-theme="${opts.theme}"` : "";
  const maxH = opts.maxHeight ? `--rr-max:${opts.maxHeight}px;` : "--rr-max:none;";
  const title = `Run receipt — ${receipt.task || receipt.sessionId}`;
  const list = parts.rows.length
    ? `<ol class="rr-list">${rowsHtml(parts)}</ol>`
    : `<p class="rr-empty">Nothing happened yet</p>`;
  return `<!doctype html>
<html lang="en">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width,initial-scale=1">
<meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; img-src data:; base-uri 'none'; form-action 'none'">
<meta name="referrer" content="no-referrer">
<meta name="generator" content="run-receipts">
<title>${esc(title)}</title>
<style>${RECEIPT_CSS}</style>
</head>
<body class="rr-page">
<div class="rr${receipt.working ? "" : " rr-finished"}"${theme} style="${maxH}--rr-lane-spans:${parts.laneSpans}">
<section class="rr-tape" aria-label="Run receipt">
<div class="rr-body${opts.maxHeight ? "" : " rr-body-full"}" tabindex="0" role="region" aria-label="Run log">
${parts.head}
${list}
${footHtml(receipt, opts)}
</div>
</section>
<div class="rr-tools" hidden><button type="button" id="rr-replay">Reprint</button><button type="button" id="rr-theme" aria-pressed="false">Carbon copy</button><a download="receipt.txt" href="data:text/plain;charset=utf-8,${encodeURIComponent(renderTranscript(receipt, opts))}">Plain text</a></div>
</div>
<script type="application/json" id="rr-data">${scriptJson(receipt)}</script>
<script>${ENHANCE_JS}</script>
</body>
</html>
`;
}
