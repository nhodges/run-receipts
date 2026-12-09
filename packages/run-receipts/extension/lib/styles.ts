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
  --live-secondary:#c1b8a9;--shadow:0 0 0 1px #ffffff20,0 12px 28px #0009;
`;

export const RECEIPT_CSS = `
*{box-sizing:border-box}
[hidden]{display:none!important}
html,body{margin:0;min-height:100%}
.rr{
  ${LIGHT.trim()}
  --mono:ui-monospace,"SF Mono","Cascadia Mono","Segoe UI Mono","Roboto Mono",Menlo,Consolas,"DejaVu Sans Mono","Liberation Mono",monospace;
  --inset:22px;
  --columns:5ch var(--rr-gutter,46px) minmax(0,1fr);
  color-scheme:light;background:var(--desk);color:var(--ink);font:13px/20px var(--mono);font-variant-numeric:tabular-nums;
  min-height:100vh;display:flex;flex-direction:column;align-items:center;padding:40px 16px;overflow-wrap:anywhere;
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
@media screen{.rr-run-slot:not([hidden]) + .rr-head-slot h1{opacity:0}}
.rr-run{position:sticky;top:0;z-index:2;display:flex;align-items:baseline;gap:12px;justify-content:space-between;
  padding:5px 0;margin-bottom:8px;border-bottom:1px solid var(--rule);background:var(--paper);font-size:11px;line-height:16px}
.rr-run-slot .rr-run{position:absolute;inset:0 0 auto;margin:0;z-index:auto}
.rr-run-slot .rr-run::before,.rr-run-slot .rr-run::after{content:"";position:absolute;inset-inline:calc(-1 * var(--inset));pointer-events:none}
.rr-run-slot .rr-run::before{inset-block:0;background:var(--paper);z-index:-1}
.rr-run-slot .rr-run::after{top:calc(100% + 1px);height:var(--rr-run-fade);background:linear-gradient(var(--paper) 75%,transparent)}
.rr-run-title{min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rr-run-state{flex:none;color:var(--muted);text-transform:uppercase;font-weight:700}
.rr-brand{font-size:11px;line-height:16px;letter-spacing:.32em;text-transform:uppercase;color:var(--muted)}
.rr-brand b{color:var(--ink)}
.rr-head h1{font:700 19px/26px var(--mono);margin:8px 0 6px;letter-spacing:-.01em}
.rr-meta{font-size:11px;line-height:17px;color:var(--muted);text-transform:uppercase;letter-spacing:.06em}
.rr-cols{display:grid;grid-template-columns:var(--columns) auto;border-top:3px double var(--ink);margin-top:12px;padding-top:10px;color:var(--faint);line-height:16px;letter-spacing:.1em;text-transform:uppercase}
.rr-cols span{font-size:10.5px}
.rr-cols span:nth-child(2){grid-column:3}
.rr-list{list-style:none;margin:0;padding:0}
.rr-body{padding:0 var(--inset) 26px;max-height:var(--rr-max,none);overflow:auto;scroll-padding-top:35px;scroll-padding-bottom:26px}
.rr-body-full{overflow:visible}
.rr-phase,.rr-row{position:relative}
.rr-phase h2{display:flex;align-items:center;gap:10px;margin:0;padding:10px 0 4px;font:700 11px/16px var(--mono);letter-spacing:.22em;text-transform:uppercase;color:var(--ink)}
.rr-phase h2::before,.rr-phase h2::after{content:"";flex:1;border-top:1px dashed var(--rule)}
.rr-row{display:grid;grid-template-columns:var(--columns)}
.rr-row time{grid-column:1;grid-row:1;color:var(--faint);padding-top:4px}
.rr-live .rr-row time{color:var(--live-time,var(--faint))}
.rr-gutter{position:absolute;left:calc(5ch + 4px);width:calc(var(--rr-gutter,46px) - 4px);top:0;bottom:0}
.rr-main{grid-column:3;grid-row:1;padding:4px 0;min-width:0}
.rr-line{display:flex;align-items:baseline}
.rr-item{min-width:0;color:var(--muted)}
.rr-item b,.rr-item a{font-weight:700;color:var(--ink)}
.rr-leader{flex:1;min-width:3px;margin:0 6px;border-bottom:1px dotted var(--dots);transform:translateY(-4px)}
.rr-result{flex:none;max-width:55%;text-align:right}
.rr-result.ok{color:var(--stamp)}
.rr-removed{font-weight:400;color:var(--muted)}
.rr-code,.rr-bracket{--stroke:solid;--weight:2px}
.rr-code.dashed,.rr-bracket.dashed{--stroke:dashed}
.rr-code.dotted,.rr-bracket.dotted{--stroke:dotted}
.rr-code.double,.rr-bracket.double{--stroke:double;--weight:3px}
.rr-code{display:inline-block;font:700 10.5px/14px var(--mono);letter-spacing:.04em;padding:0 3px;margin-right:3px;border:var(--weight) var(--stroke) var(--ink);vertical-align:1px;color:var(--ink)}
.rr-code.primary{background:var(--ink);color:var(--paper)}
.rr-bracket{position:absolute;top:0;bottom:0;left:var(--lane-x);right:3px;border-left:var(--weight) var(--stroke) var(--ink)}
.rr-bracket.start{top:13px;border-top:var(--weight) var(--stroke) var(--ink)}
.rr-bracket.start.tip{bottom:auto;height:8px}
.rr-bracket.end,.rr-bracket.tip:not(.start){bottom:auto;height:15px}
.rr-bracket.end{border-bottom:var(--weight) var(--stroke) var(--ink)}
.rr-bracket.node::after{content:"";position:absolute;left:0;right:0;top:13px;border-top:var(--weight) var(--stroke) var(--ink)}
.rr-bracket.node::before{content:"";position:absolute;z-index:1;left:-5px;top:10px;width:8px;height:8px;background:var(--paper);border:2px solid var(--ink)}
.rr-bracket.solid.node::before,.rr-bracket.double.node::before{background:var(--ink)}
.rr-aside{margin:2px 0;color:var(--muted)}
.rr-note{margin:10px 0 4px;padding:8px 10px 9px;border-block:1px dashed var(--dots);border-inline-start:3px double var(--ink);position:relative}
.rr-note::before{content:attr(data-from);position:absolute;top:-8px;left:8px;max-width:90%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;background:var(--paper);padding:0 5px;font-size:10px;line-height:14px;letter-spacing:.14em;text-transform:uppercase;color:var(--muted)}
.rr-live .rr-aside,.rr-live .rr-note::before{color:var(--live-secondary,var(--muted))}
.m{font-weight:700;text-decoration:underline;text-underline-offset:2px}
.s-failed .rr-result,.s-failed .rr-removed{color:var(--red)}
.s-failed .rr-code{color:var(--paper);background:var(--red);border-color:var(--red)}
.rr-more{margin:3px 0 2px}
.rr-more summary{cursor:pointer;list-style:none;font-size:12px;color:var(--muted)}
.s-failed .rr-more summary{color:var(--red)}
.rr-foot summary::-webkit-details-marker,.rr-more summary::-webkit-details-marker{display:none}
.rr-foot summary::before,.rr-more summary::before{content:"[+] ";color:var(--muted)}
.rr-foot details[open] > summary::before,.rr-more[open] > summary::before{content:"[−] "}
.rr-more pre{margin:5px 0 2px;padding:7px 9px;font:12px/18px var(--mono);white-space:pre-wrap;border-left:3px double currentColor}
.s-failed .rr-more pre{color:var(--red);background:var(--red-bg)}
.rr-foot{margin-top:12px}
.rr-details{border-top:3px double var(--ink);padding-top:8px}
.rr-sum{font-weight:700;cursor:pointer;list-style:none}
.rr-sum-details{display:flex;flex-wrap:wrap;gap:0 2ch;padding-inline-start:4ch;font-weight:400}
.rr-foot dl{margin:8px 0}
.rr-foot dl div{display:flex;align-items:baseline}
.rr-foot dt,.rr-foot thead,.rr-grand small{color:var(--muted);text-transform:uppercase;font-size:11.5px;letter-spacing:.06em}
.rr-foot dd{margin:0;font-weight:700;text-align:right}
.rr-foot table{border-collapse:collapse;width:100%;text-align:left;margin:10px 0}
.rr-foot th,.rr-foot td{padding:3px 6px 3px 0;border-bottom:1px dotted var(--dots);vertical-align:top}
.rr-foot tr > :last-child{text-align:right;padding-right:0}
.rr-grand{border-top:3px double var(--ink);margin-top:12px;padding-top:8px;display:flex;align-items:baseline;font:700 17px/26px var(--mono);letter-spacing:.02em;text-transform:uppercase}
.rr-grand small{display:block;text-align:right;font-weight:400;line-height:16px}
.rr-stamp{width:max-content;max-width:95%;margin:12px auto 0;position:relative;transform:rotate(-9deg);border:3px double currentColor;color:var(--stamp);padding:5px 12px 4px;background:var(--paper);font:700 15px/19px var(--mono);letter-spacing:.14em;text-transform:uppercase;text-align:center;border-radius:4px}
.rr-stamp.fail{color:var(--red)}
.rr-stamp small{display:block;font:700 10px/14px var(--mono);letter-spacing:.2em}
.rr-barcode{display:flex;justify-content:center;gap:2px;height:38px;margin:16px 0 6px}
.rr-barcode i{background:var(--ink)}
.rr-fine{margin:6px 0 0;text-align:center;font-size:10.5px;line-height:16px;color:var(--faint);letter-spacing:.04em}
.rr-tools{width:520px;max-width:100%;display:flex;flex-wrap:wrap;justify-content:flex-end;gap:4px 18px;padding:16px 4px 0}
.rr-tools button,.rr-tools a{background:none;color:var(--muted);border:0;border-bottom:1px dashed currentColor;padding:0;font:11px/18px var(--mono);letter-spacing:.08em;text-transform:uppercase;text-decoration:none;cursor:pointer}
.rr-live{height:100vh;height:100dvh;min-height:0;justify-content:flex-end;padding:12px 16px 0;overflow:hidden}
.rr-live .rr-tape{min-height:0;display:flex;flex-direction:column}
.rr-live .rr-body{--rr-run-fade:22px;min-height:0;overflow-anchor:none;padding-bottom:32px}
.rr-live .rr-body:has(> .rr-run-slot:not([hidden])){scroll-padding-top:calc(27px + var(--rr-run-fade))}
.rr-live .rr-tools{padding:4px 4px 12px;flex:none;order:-1}
.rr-settled{padding-bottom:12px}
.rr-settled .rr-tools{padding:16px 4px 0;order:0}
.rr-printer{width:560px;max-width:100%;background:var(--slot);color:var(--slot-ink);border-radius:10px 10px 0 0;position:relative;z-index:2;flex:none}
.rr-printer::before{content:"";display:block;height:7px;margin:0 28px;background:#000;border-radius:0 0 4px 4px}
.rr-pbar{display:grid;grid-template-columns:8px max-content minmax(0,1fr) max-content;align-items:center;gap:12px;padding:11px 20px 14px;font-size:12px;line-height:18px}
.rr-led{width:8px;height:8px;border-radius:50%;background:var(--slot-dim)}
.rr-printer.is-live .rr-led{background:var(--led)}
.rr-printer.is-jammed .rr-led{background:#625d55}
.rr-pcount{white-space:nowrap}
.rr-pstate{font-weight:700;letter-spacing:.12em;text-transform:uppercase}
.rr-pdoing{color:var(--activity,var(--slot-dim));min-width:0;white-space:nowrap;overflow:hidden;text-overflow:ellipsis}
.rr-caret{display:none;width:.6em;height:1em;background:currentColor;margin-left:4px;vertical-align:-2px}
.rr-printing .rr-row:last-child .rr-caret{display:inline-block}
.rr-jump{position:sticky;bottom:0;display:none;margin:0 0 0 auto;padding:3px 8px;border:1px solid var(--muted);background:var(--paper);color:var(--ink);cursor:pointer;font:inherit}
.rr-jump.show{display:block}
.rr-status,.rr-empty{color:var(--muted);margin:8px 0}
.rr-sr{position:absolute;width:1px;height:1px;padding:0;margin:-1px;overflow:hidden;clip-path:inset(50%);white-space:nowrap}
.rr-row.enter{background:color-mix(in srgb,var(--ink) 5%,var(--paper))}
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
  .rr{padding-left:8px;padding-right:8px}
  .rr{--inset:12px}
  .rr-pbar{gap:4px 8px;padding:8px 12px}
  .rr-pdoing{grid-row:2;grid-column:2/-1}
  .rr-pcount{grid-column:4}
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
