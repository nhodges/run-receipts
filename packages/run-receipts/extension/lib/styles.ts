const LIGHT = `
  --desk:#e6e1d5;--paper:#fcfaf4;--ink:#1d1b18;--muted:#5a554c;--faint:#6f695e;
  --rule:#b9b2a2;--dots:#a69f90;--red:#b42318;--red-bg:#fbe9e5;--stamp:#0b6b4a;
  --slot:#24221f;--slot-ink:#f1ece0;--slot-dim:#b8b1a2;--led:#58d39b;
  --shadow:0 1px 1px #3c321e1f,0 10px 24px #3c321e24;
`;
const DARK = `
  --desk:#0e0d0c;--paper:#27231e;--ink:#efe9dc;--muted:#b9b1a1;--faint:#b1a798;
  --rule:#a39a89;--dots:#a39a89;--red:#ff8e7f;--red-bg:#3a1f1b;--stamp:#6fd3a7;
  --slot:#2b2824;--slot-ink:#efe9dc;--slot-dim:#a39b8b;--activity:#b9b1a1;--live-time:#c2b9aa;--led:#58d39b;
  --prose:#a49a89;--shadow:0 0 0 1px #ffffff20,0 12px 28px #0009;
`;

export const RECEIPT_CSS = `
*{box-sizing:border-box}
[hidden]{display:none!important}
html,body{margin:0;min-height:100%}
.rr{
  ${LIGHT.trim()}
  --mono:ui-monospace,"SF Mono","Cascadia Mono","Segoe UI Mono","Roboto Mono",Menlo,Consolas,"DejaVu Sans Mono","Liberation Mono",monospace;
  --inset:22px;--tail:24px;--lane-pitch:16px;--lane-start:10px;--lane-end:22px;
  --time-width:42px;--badge-width:26px;--badge-gap:10px;--row-pad:8px;
  --columns:var(--time-width) calc(var(--lane-start) + var(--lane-end) + var(--rr-lane-spans,1) * var(--lane-pitch)) minmax(0,1fr);
  color-scheme:light;background:var(--desk);color:var(--ink);font:13px/20px var(--mono);font-variant-numeric:tabular-nums;
  min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:40px 0;overflow-wrap:anywhere;
}
.rr[data-theme=dark]{${DARK}color-scheme:dark}
@media (prefers-color-scheme:dark){.rr:not([data-theme]){${DARK}color-scheme:dark}}
.rr-tape{position:relative;width:520px;max-width:100%;background:var(--desk);box-shadow:var(--shadow)}
.rr-head::before,.rr-finished .rr-tape::after,.rr-settled .rr-tape::after{
  content:"";position:absolute;left:0;right:0;height:8px;pointer-events:none;
  background:linear-gradient(135deg,var(--paper) 25%,transparent 25%) 0 0/16px 16px,
    linear-gradient(225deg,var(--paper) 25%,transparent 25%) 0 0/16px 16px;
}
.rr-head::before{inset-inline:calc(-1 * var(--inset));top:0;transform:scaleY(-1)}
.rr-tape::after{bottom:-8px}
.rr-head{position:relative;text-align:center;padding:22px 0 12px;background:var(--paper)}
.rr-body{background:linear-gradient(var(--desk) 8px,var(--paper) 8px);background-attachment:local}
.rr-head::before{background-color:var(--desk)}
.rr-run-slot{position:sticky;top:0;height:0;z-index:2}
.rr-run{display:flex;align-items:baseline;gap:12px;justify-content:space-between;
  padding:8px 0 9px;background:var(--paper);font-size:11px;line-height:16px}
.rr-run-slot .rr-run{position:absolute;inset:0 0 auto;margin:0;z-index:auto}
.rr-run-slot .rr-run::before{content:"";position:absolute;inset:0 calc(-1 * var(--inset));pointer-events:none;z-index:-1;background:var(--paper)}
.rr-body.is-snapped .rr-run::before{bottom:calc(-1 * var(--rr-run-clearance))}
.rr-run::after{content:"";position:absolute;inset:auto 0 0;border-bottom:1px solid var(--rule);pointer-events:none}
.rr-run-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rr-run-state{flex:none;color:var(--muted);text-transform:uppercase;font-weight:700}
.rr-brand{font-size:11px;line-height:16px;letter-spacing:.32em;text-transform:uppercase;color:var(--muted)}
.rr-brand b{color:var(--ink)}
.rr-head h1{font:700 19px/26px var(--mono);margin:8px 0 6px;letter-spacing:-.01em}
.rr-meta{font-size:11px;line-height:17px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.rr-cols{display:grid;grid-template-columns:var(--columns) auto;border-top:3px double var(--ink);margin-top:12px;padding-top:10px;color:var(--faint);line-height:16px;letter-spacing:.1em;text-transform:uppercase}
.rr-cols span{font-size:10.5px}
.rr-cols span:nth-child(2){grid-column:3;padding-inline-start:calc(var(--badge-width) + var(--badge-gap))}
.rr-cols span:last-child{grid-column:4;text-align:right}
.rr-list{list-style:none;margin:0;padding:0}
.rr-body{padding:0 var(--inset) var(--tail);max-height:var(--rr-max,none);overflow:auto;scroll-padding-bottom:26px}
.rr-body-full{overflow:visible}
.rr-phase,.rr-row{position:relative}
.rr-phase h2{display:flex;align-items:center;gap:10px;margin:0;padding:15px 0 6px;font:700 11px/16px var(--mono);letter-spacing:.22em;text-transform:uppercase;color:var(--ink)}
.rr-phase h2::before,.rr-phase h2::after{content:"";flex:1;border-top:1px dashed var(--rule)}
.rr-row{display:grid;grid-template-columns:var(--columns)}
.rr-row time{grid-column:1;grid-row:1;color:var(--faint);font-size:11px;line-height:20px;padding-top:var(--row-pad);white-space:nowrap}
.rr-live .rr-row time{color:var(--live-time,var(--faint))}
.rr-gutter{position:absolute;left:calc(var(--time-width) + var(--lane-start));top:0;bottom:0}
.rr-main{grid-column:3;grid-row:1;display:grid;grid-template-columns:var(--badge-width) minmax(0,1fr);
  align-items:baseline;column-gap:var(--badge-gap);padding:var(--row-pad) 0;min-width:0}
.rr-main:has(>.rr-aside,>.rr-note,>.rr-more){padding-bottom:14px}
.rr-main>*{grid-column:2;min-width:0}
.rr-main>.rr-badge{grid-column:1;grid-row:1}
.rr-badge .rr-code{margin:0}
.rr-line{grid-row:1;display:flex;flex-wrap:wrap;align-items:baseline;row-gap:4px;line-height:20px}
.rr-item{min-width:0;color:var(--ink)}
.rr-line:has(>.rr-diff){flex-wrap:nowrap}
.rr-line:has(.rr-agent-list){line-height:24px}
.rr-agent-tail{white-space:nowrap}
.rr-agent-list,.rr-token{display:inline-block;max-width:100%;vertical-align:baseline}
.rr-agent-list .rr-code{font-size:10px;line-height:12px;margin:0 3px}
.rr-token{position:relative}
.rr-command{white-space:normal}
.rr-amount{display:flex;align-items:baseline;flex:1 0 auto;min-width:0;max-width:100%;justify-content:flex-end}
.rr-item b,.rr-item a{font-weight:700;color:var(--ink)}
.rr-leader{flex:1;min-width:3px;margin:0 6px;border-bottom:1px dotted var(--dots);transform:translateY(-4px)}
.rr-result{min-width:0;text-align:right}
.rr-diff .rr-result,.k-test .rr-result{white-space:nowrap;overflow-wrap:normal}
.rr-line.result-wrapped .rr-leader{visibility:hidden}
.rr-amount .rr-leader{container-type:inline-size;min-width:0;border:0}
.k-test .rr-leader{min-width:16px}
@container (min-width:16px){
  .rr-amount .rr-leader::after{content:"";display:block;border-bottom:1px dotted var(--dots)}
}
.rr-result.ok{color:var(--stamp)}
.rr-removed{font-weight:400;color:var(--muted)}
.rr-code,.rr-bracket{--stroke:solid;--weight:2px}
.rr-code.dashed,.rr-bracket.dashed{--stroke:dashed}
.rr-code.dotted,.rr-bracket.dotted{--stroke:dotted}
.rr-code.double,.rr-bracket.double{--stroke:double;--weight:3px}
.rr-code{display:inline-block;font:700 10.5px/14px var(--mono);letter-spacing:.04em;padding:0 3px;margin-right:3px;border:var(--weight) var(--stroke) var(--ink);vertical-align:1px;color:var(--ink)}
.rr-code.primary{background:var(--ink);color:var(--paper)}
.rr-bracket{position:absolute;top:0;bottom:0;left:calc(var(--lane-index) * var(--lane-pitch));width:8px;border-left:var(--weight) var(--stroke) var(--ink)}
.rr-bracket.start{top:calc(var(--row-pad) + 9px);border-top:var(--weight) var(--stroke) var(--ink)}
.rr-bracket.start.tip{bottom:auto;height:8px}
.rr-bracket.end,.rr-bracket.tip:not(.start){bottom:auto;height:calc(var(--row-pad) + 11px)}
.rr-bracket.end{border-bottom:var(--weight) var(--stroke) var(--ink)}
.rr-bracket.node::after{content:"";position:absolute;left:0;right:0;top:calc(var(--row-pad) + 9px);border-top:var(--weight) var(--stroke) var(--ink)}
.rr-bracket.node::before{content:"";position:absolute;z-index:1;box-sizing:border-box;left:-3px;top:calc(var(--row-pad) + 6px);width:7px;height:7px;background:var(--paper);border:2px solid var(--ink)}
.rr-bracket.solid.node::before,.rr-bracket.double.node::before{background:var(--ink)}
.rr-aside{margin:8px 0 4px;color:var(--prose,var(--muted));font-size:12px;line-height:18px;max-width:54ch}
.rr-note{margin:10px 0 6px;padding:10px 12px 12px;font-size:12px;line-height:18px;color:var(--prose,var(--muted));border-block:1px dashed var(--dots);border-inline-start:3px double var(--ink)}
.rr-note-label{display:block;margin:0 0 8px -2px;font-size:10px;line-height:14px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.m{font-weight:700;text-decoration:underline;text-underline-offset:2px}
.s-failed .rr-result,.s-failed .rr-removed{color:var(--red)}
.s-failed .rr-code{color:var(--paper);background:var(--red);border-color:var(--red)}
.rr-more{margin:8px 0 6px}
.rr-more summary{cursor:pointer;list-style:none;font-size:12px;color:var(--muted)}
.s-failed .rr-more summary{color:var(--red)}
.rr-foot summary::-webkit-details-marker,.rr-more summary::-webkit-details-marker{display:none}
.rr-foot summary::before,.rr-more summary::before{content:"[+] ";color:var(--muted)}
.rr-foot details[open] > summary::before,.rr-more[open] > summary::before{content:"[−] "}
.rr-more pre{margin:8px 0 2px;padding:10px 12px 12px;font:12px/18px var(--mono);white-space:pre-wrap;border-left:3px double currentColor}
.rr-detail-bullet{display:block;padding-inline-start:2ch;text-indent:-2ch;margin-bottom:6px}
.rr-detail-bullet:last-child{margin-bottom:0}
.s-failed .rr-more pre{color:var(--red);background:var(--red-bg)}
.rr-foot{margin-top:12px}
.rr-details{border-top:3px double var(--ink);padding-top:8px}
.rr-sum{font-weight:700;cursor:pointer;list-style:none}
.rr-sum-details{display:grid;gap:2px;margin-top:3px;padding-inline-start:4ch;font-weight:400}
.rr-foot dl{margin:8px 0}
.rr-foot dl div{display:flex;align-items:baseline;padding:3px 0;line-height:1.6}
.rr-foot dl .rr-leader{min-width:24px}
.rr-foot dt,.rr-foot thead,.rr-grand small{color:var(--muted);text-transform:uppercase;font-size:11.5px;letter-spacing:.06em}
.rr-foot dd{margin:0;font-weight:700;text-align:right}
.rr-foot td:nth-child(2){overflow-wrap:normal}
.rr-foot table{border-collapse:collapse;width:100%;text-align:left;margin:10px 0}
.rr-foot th,.rr-foot td{padding:10px 8px 10px 0;border-bottom:1px dotted var(--dots);vertical-align:top;line-height:1.45}
.rr-foot thead th,.rr-foot table tr > :last-child{white-space:nowrap}
.rr-foot tr > :first-child{padding-inline-end:14px;width:1%;overflow-wrap:normal}
.rr-foot table tr > :last-child{width:1%}
.rr-foot tr > :last-child{text-align:right;padding-right:0}
.rr-grand{border-top:3px double var(--ink);margin-top:12px;padding-top:8px;display:flex;align-items:baseline;font:700 17px/26px var(--mono);letter-spacing:.02em;text-transform:uppercase}
.rr-grand small{display:block;text-align:right;font-weight:400;line-height:16px}
.rr-stamp{width:max-content;max-width:95%;margin:12px auto 24px;position:relative;transform:rotate(-9deg);border:3px double currentColor;color:var(--stamp);padding:5px 12px 4px;background:var(--paper);font:700 15px/19px var(--mono);letter-spacing:.14em;text-transform:uppercase;text-align:center;border-radius:4px}
.rr-stamp.fail{color:var(--red)}
.rr-stamp small{display:block;font:700 10px/14px var(--mono);letter-spacing:.2em}
.rr-barcode{display:flex;justify-content:center;gap:2px;height:38px;margin:16px 0 0}
.rr-barcode i{background:var(--ink)}
.rr-fine{margin:12px 0 0;text-align:center;font-size:11px;line-height:16px;color:var(--faint);letter-spacing:.04em}
.rr-session-id{display:block;margin-bottom:12px}
.rr-tools{width:520px;max-width:100%;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px 18px;margin:20px 0 18px;padding:0 4px}
.rr-tools button,.rr-tools a{background:none;color:var(--muted);border:0;border-bottom:1px dashed currentColor;padding:0;font:11px/18px var(--mono);letter-spacing:.08em;text-transform:uppercase;text-decoration:none;cursor:pointer}
.rr-live{height:100vh;height:100dvh;min-height:0;justify-content:flex-end;padding:12px 0 0;overflow:hidden}
.rr-live .rr-tape{min-height:0;display:flex;flex-direction:column}
.rr-live .rr-body{min-height:0;overflow-anchor:none;--rr-run-clearance:12px;--rr-end-inset:calc(var(--rr-printer-height,0px) + 16px);padding-bottom:var(--rr-end-inset);scroll-padding-bottom:var(--rr-end-inset)}
.rr-end-slack{height:var(--rr-end-slack,0px)}
.rr-live .rr-body:has(> .rr-run-slot:not([hidden])){scroll-padding-top:calc(var(--rr-run-height,41px) + var(--rr-run-clearance))}
.rr-live .rr-tools{margin:0;padding:4px 4px 12px;flex:none;order:-1}
.rr-settled{padding-bottom:12px}
.rr-settled .rr-body{--rr-end-inset:var(--tail)}
.rr-body.is-snapped{--rr-run-fade:0px}
.rr-settled .rr-tools{margin:20px 0 18px;padding:0 4px;order:0}
.rr-printer{width:560px;max-width:100%;background:var(--slot);color:var(--slot-ink);border-radius:10px 10px 0 0;position:relative;z-index:2;flex:none}
.rr-printer::before{content:"";display:block;height:7px;margin:0 28px;background:#000;border-radius:0 0 4px 4px}
.rr-pbar{display:grid;grid-template-columns:8px max-content minmax(0,1fr) max-content;align-items:center;gap:12px;padding:11px 20px 14px;font-size:12px;line-height:18px}
.rr-led{width:8px;height:8px;border-radius:50%;background:var(--slot-dim)}
.rr-printer.is-live .rr-led{background:var(--led)}
.rr-printer.is-jammed .rr-led{background:#625d55}
.rr-pcount{white-space:nowrap}
.rr-pstate{font-weight:700;letter-spacing:.12em;text-transform:uppercase}
.rr-pdoing{color:var(--activity,var(--slot-dim));min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rr-caret{display:none;position:absolute;width:.45em;height:1em;margin-top:.22em;background:currentColor;pointer-events:none}
.rr-printing .rr-row:last-child .rr-caret{display:inline-block}
.rr-jump{position:sticky;bottom:0;display:none;margin:0 0 0 auto;padding:3px 8px;border:1px solid var(--muted);background:var(--paper);color:var(--ink);cursor:pointer;font:inherit}
.rr-jump.show{display:block}
.rr-status,.rr-empty{color:var(--muted);margin:8px 0}
.rr-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.rr-row.enter,.rr-printing .rr-row:last-child{margin-inline:-8px;padding-inline:8px;background:color-mix(in srgb,var(--ink) 5%,var(--paper))}
.rr-row.enter .rr-gutter,.rr-printing .rr-row:last-child .rr-gutter{margin-left:8px}
@media (prefers-reduced-motion:no-preference){
  .rr-row.enter{animation:tt-print .22s steps(4,end) both}
  .rr-row.enter.branch-arrival{animation:none}
  .rr-caret{animation:tt-blink 1.2s steps(1) infinite}
  .rr-stamp{animation:tt-stamp .18s cubic-bezier(.2,1.6,.4,1) both}
}
@keyframes tt-print{from{opacity:0}to{opacity:1}}
@keyframes tt-blink{50%{opacity:.25}}
@keyframes tt-stamp{from{transform:rotate(-9deg) scale(1.5);opacity:0}to{transform:rotate(-9deg);opacity:1}}
@media (max-width:480px){
  .rr-pbar{grid-template-columns:8px minmax(0,1fr) max-content;gap:4px 8px;padding:10px 14px 12px}
  .rr-pdoing{grid-row:2;grid-column:2/-1;white-space:normal;display:-webkit-box;
    -webkit-box-orient:vertical;-webkit-line-clamp:2;font-size:11px;line-height:16px}
  .rr-pcount{grid-column:3;grid-row:1;font-size:11px}
}
@media (max-width:420px){
  .rr{--inset:12px;--tail:28px;--time-width:36px;--badge-gap:8px;--lane-pitch:14px;--lane-start:12px;--lane-end:19px}
  .rr-row time{font-size:10.5px;line-height:14px;padding-top:calc(var(--row-pad) + 2px)}
  .rr-line{font-size:13px;line-height:1.55}
  .rr-line:has(.rr-agent-list){line-height:1.55}
  .rr-agent-list{display:inline}
  .rr-item{text-wrap:pretty}
  .rr-main>.rr-note,.rr-main>.rr-more{grid-column:1/-1}
  .rr-foot dt{font-size:10.5px}
  .rr-foot table,.rr-foot thead{font-size:11px;line-height:16px}
  .rr-foot tr{display:grid;grid-template-columns:74px minmax(0,1fr) 36px;column-gap:12px;border-bottom:1px dotted var(--dots)}
  .rr-foot table tr>*{padding:10px 0;border:0}
  .rr-foot table tr>:is(:first-child,:last-child){width:auto;padding-inline:0}
  .rr-foot td:nth-child(2){font-size:11.5px;line-height:1.45}
  .rr-tools,.rr-live .rr-tools,.rr-settled .rr-tools{padding-inline:var(--inset)}
}
@media print{
  .rr,.rr[data-theme]{${LIGHT}--paper:#fff;background:#fff;display:block;height:auto;padding:0}
  .rr-tape{margin:auto;box-shadow:none;display:block!important}
  .rr-body{max-height:none;overflow:visible}
  .rr-tools,.rr-jump,.rr-printer,.rr-run,.rr-run-slot{display:none!important}
  .rr-row,.rr-foot table,.rr-stamp{break-inside:avoid}
  .rr-stamp,.rr-code,.rr-barcode{print-color-adjust:exact}
}
`;
