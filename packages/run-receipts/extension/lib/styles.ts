/** All receipt styling, inlined into every page. No fonts or images are fetched. */
const DARK = `--bg:#1b1a1d;--card:#19181b;--ink:#ececee;--title:#fff;--muted:#a6a5a8;--faint:#7c7b7e;--line:#262528;--chip:#262528;--chip-ink:#e6e6e8;
--note:#222124;--fail:#f37c73;--fail-bg:#342121;--fail-dot:#fc6054;--warn:#e2b25c;--warn-bg:#33291a;--warn-dot:#e2a53c;--ok:#6cc79a;--ok-bg:#1c2b23;--mention:#3b9dff;
--rail:#0084ff;--rail-new:#47a4ff;--rail-run:#47a4ff;--thumb:#828184;--shadow:none;
--a0:#3879e3;--a1:#8156f2;--a2:#e04283;--a3:#2bb5a3;--a4:#e0962a;--a5:#6f7bf0`;

export const RECEIPT_CSS = String.raw`
:root{color-scheme:light dark}
.rr{--bg:#f9f9f9;--card:#fff;--ink:#1a1a1a;--title:#000;--muted:#4f4f4f;--faint:#797979;--line:#e8e8e8;--chip:#efefef;--chip-ink:#1a1a1a;
--note:#f3f3f3;--fail:#c2362d;--fail-bg:#fdeae8;--fail-dot:#fc6054;--warn:#8a5a0a;--warn-bg:#fbf1dc;--warn-dot:#e2a53c;--ok:#1f7a4a;--ok-bg:#e6f4ec;--mention:#066ce5;
--rail:#78bffe;--rail-new:#0064cc;--rail-run:#0064cc;--thumb:#737373;--shadow:0 1px 2px rgba(0,0,0,.04);
--a0:#2a77e3;--a1:#8156f2;--a2:#e04283;--a3:#0d9488;--a4:#d97706;--a5:#4f46e5;--knock:var(--card);
font:13px/1.45 Inter,ui-sans-serif,system-ui,-apple-system,"Segoe UI",Roboto,sans-serif;color:var(--ink)}
.rr[data-theme=dark],.dark .rr{${DARK}}
@media (prefers-color-scheme:dark){.rr:not([data-theme=light]){${DARK}}}
body.rr-page{margin:0;background:var(--bg);min-height:100vh}
.rr-page .rr{background:var(--bg);padding:32px 16px 48px;min-height:100vh;box-sizing:border-box}
.rr-card{position:relative;box-sizing:border-box;max-width:560px;margin:0 auto;background:var(--card);border:1px solid var(--line);border-radius:12px;box-shadow:var(--shadow);overflow:hidden}
.rr-head{display:flex;align-items:baseline;gap:9px;padding:15px 16px 5px}
.rr:not(.rr-live) .rr-card{overflow:clip}.rr:not(.rr-live) .rr-head{position:sticky;top:0;z-index:2;background:var(--card)}
.rr-head h1{font-size:13px;font-weight:600;color:var(--title);margin:0;white-space:nowrap}
.rr-task{color:var(--faint);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rr-count{color:var(--faint);white-space:nowrap;font-variant-numeric:tabular-nums}
.rr-body{position:relative;max-height:var(--rr-max,560px);overflow:auto;scrollbar-width:thin;padding:0 16px 20px;outline:none}
.rr-body:focus-visible{box-shadow:inset 0 0 0 2px var(--a0)}
.rr-fade .rr-body[data-top],.rr-fade .rr-body[data-below]{--ft:0px;--fb:0px;-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 var(--ft),#000 calc(100% - var(--fb)),transparent 100%);mask-image:linear-gradient(to bottom,transparent 0,#000 var(--ft),#000 calc(100% - var(--fb)),transparent 100%)}
.rr-fade .rr-body[data-top]{--ft:12px}.rr-fade .rr-body[data-below]{--fb:12px}
.rr-list{list-style:none;margin:0;padding:0}
.rr-row{display:grid;grid-template-columns:var(--rr-gutter,39px) minmax(0,1fr) auto;column-gap:14px;position:relative;min-height:36px}
.rr-gutter{position:relative}
.rr-gutter>svg{position:absolute;inset:0;width:100%;height:100%}
.rr-gutter svg{overflow:visible}
.rr-gutter .rail{fill:none;stroke:var(--rail);stroke-width:1.75;stroke-linecap:round}
.rr-dot{fill:var(--rail);stroke:var(--knock);stroke-width:2;transition:fill .14s ease}
.rr-dot.fail{fill:var(--fail-dot)}.rr-dot.warn{fill:var(--warn-dot)}
.rr-dot.ask{fill:var(--card);stroke:var(--rail);stroke-width:1.75}
.rr-dot.open{fill:var(--card);stroke:var(--rail);stroke-width:1.5;stroke-dasharray:2 2}
.rr-halo{display:none;fill:none;stroke:var(--rail-run);stroke-width:2.2;opacity:.16;transform-box:fill-box;transform-origin:center}
.rr-row.s-running .rr-halo,.rr-row.working .rr-halo{display:inline}
.rr-row.working:not(.pre) .rr-halo{animation:rr-halo .12s ease-out both}
.rr-live .rr-row:last-child .rr-dot.ok:not(.ask){fill:var(--rail-new)}
.rr .rr-row.s-running .rr-dot.ok:not(.ask),.rr .rr-row.working .rr-dot.ok:not(.ask){fill:var(--rail-run)}
.rr-row.pre .rr-dot,.rr-row.pre .rr-halo{visibility:hidden}
.rr-main{padding:6px 0;min-width:0}
.rr-line{margin:0;line-height:24px}
.rr-row time{color:var(--faint);line-height:24px;padding-top:6px;white-space:nowrap;font-variant-numeric:tabular-nums}
.rr-phase{display:grid;grid-template-columns:var(--rr-gutter,39px) 1fr;column-gap:14px;min-height:34px}
.rr-phase h2{margin:0;font-size:12px;line-height:16px;font-weight:400;color:var(--faint);padding:17px 0 1px}
.rr-list>.rr-phase:first-child{min-height:32px}.rr-list>.rr-phase:first-child h2{padding-top:15px}
.rr-mark{--c:var(--faint);display:inline-block;width:12px;height:12px;fill:var(--c);vertical-align:middle;position:relative;top:-1px;margin-right:8px}
.rr-row.s-running .rr-mark rect,.rr-row.working .rr-mark rect{animation:rr-cell .9s steps(3,jump-none) infinite}
.rr-row .rr-mark rect:nth-child(3n+1){animation-delay:-.3s}.rr-row .rr-mark rect:nth-child(3n+2){animation-delay:-.6s}.rr-row .rr-mark rect:nth-child(2n){animation-duration:.7s}
.rr-agent{font-weight:600}
.rr-act{color:var(--muted)}
.rr-chip{display:inline-flex;align-items:center;gap:5px;max-width:100%;background:var(--chip);color:var(--chip-ink);border-radius:6px;padding:0 7px;line-height:22px;vertical-align:top;margin-top:1px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-decoration:none}
.rr-chip svg{flex:none;width:13px;height:13px;stroke:currentColor;fill:none;stroke-width:1.3;stroke-linecap:round;stroke-linejoin:round;opacity:.8}
.rr-chip svg.solid{fill:currentColor;stroke:none;opacity:1}
.rr-chip svg.rr-mark{width:11px;height:11px;fill:var(--c);stroke:none;opacity:1;margin:0;top:0;animation:none}
.rr-chip .rr-mark rect{animation:none!important}
a.rr-chip:hover{box-shadow:inset 0 0 0 1px var(--line)}
a.rr-chip:focus-visible{outline:2px solid var(--a0);outline-offset:1px}
.rr-diff{font-variant-numeric:tabular-nums;white-space:nowrap;color:var(--muted)}
.rr-diff ins,.rr-diff del{color:inherit;text-decoration:none}.rr-diff del{margin-left:5px}
.rr-badge{display:inline-block;vertical-align:top;margin-top:2px;border-radius:6px;padding:0 7px;line-height:20px;font-weight:500;white-space:nowrap}
.rr-badge.fail{color:var(--fail);background:var(--fail-bg)}.rr-badge.warn{color:var(--warn);background:var(--warn-bg)}.rr-badge.ok{color:var(--ok);background:var(--ok-bg)}
.rr-aside{margin:0 0 2px;color:var(--muted);line-height:19px;max-inline-size:64ch;overflow-wrap:anywhere;white-space:pre-line}
.rr-aside .m{color:var(--mention)}
.rr-live .rr-aside{display:none}
.rr-note{margin:8px 0 6px;padding:8px 12px;background:var(--note);border-radius:10px;color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere;line-height:20px}
.rr-note .m{color:var(--mention)}.rr-note code{font-family:ui-monospace,Menlo,monospace;font-size:12px}
.rr-row.k-open .rr-line{color:var(--faint);font-style:italic}
.rr-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.rr-empty{color:var(--faint);padding:18px 0 8px;margin:0}
.rr-status{margin:8px 16px 4px;padding:8px 12px;border-radius:10px;line-height:1.4;background:var(--chip);color:var(--muted)}
.rr-status.warn{background:var(--warn-bg);color:var(--warn)}
.rr-status.bad{background:var(--fail-bg);color:var(--fail)}
.rr-status[hidden]{display:none}
.rr-jump{position:sticky;bottom:0;margin-left:auto;display:none;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;font:inherit;font-size:12px;padding:3px 10px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.08)}
.rr-jump.show{display:block}
.rr [hidden]{display:none!important}
.rr-foot{margin:0;padding:14px 16px 16px;font:12px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--muted);background:repeating-linear-gradient(90deg,var(--line) 0 6px,transparent 6px 12px) top/100% 1px no-repeat}
.rr-sum{flex:1;min-width:0;margin:0 0 8px!important;font-family:inherit;text-align:left!important;color:var(--ink)!important;text-transform:none!important;letter-spacing:0!important;font-size:12px!important;font-weight:600}
.rr-details>summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:6px}.rr-details>summary::-webkit-details-marker{display:none}
.rr-details>summary::after{content:"Run details";margin-left:auto;flex:none;white-space:nowrap;font-weight:450;color:var(--muted)}.rr-details[open]>summary::after{content:"Hide"}
.rr-details:not([open])>summary{margin:0!important}
.rr-more{display:inline}.rr-more>summary{display:inline;cursor:pointer;list-style:none}.rr-more>summary::-webkit-details-marker{display:none}
.rr-more>summary:focus-visible{outline:2px solid var(--a0);outline-offset:1px;border-radius:6px}
.rr-more pre{margin:6px 0 4px;padding:8px 12px;overflow:auto;background:var(--note);border-radius:10px;font:12px/18px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere}
.rr-foot dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0;margin:0}
.rr-foot dt{color:var(--muted);padding-right:18px}.rr-foot dd{margin:0;color:var(--ink);text-align:right;overflow-wrap:anywhere;white-space:pre-line}
.rr-foot .rr-total{border-top:1px dashed var(--line);margin-top:6px;padding-top:6px}
.rr-foot p{margin:10px 0 0;text-align:center;color:var(--faint);letter-spacing:.02em;font-size:11.5px;overflow-wrap:anywhere}
.rr-page .rr-live{padding-top:clamp(24px,13.4vh,88px)}
.rr-live .rr-card{display:flex;flex-direction:column;max-height:min(var(--rr-max,482px),calc(100vh - 48px))}
.rr-live .rr-head-slot{flex:none}.rr-live .rr-body{flex:1 1 auto;min-height:64px;max-height:none;scrollbar-width:none}
.rr-live .rr-body::-webkit-scrollbar{display:none}
.rr-thumb{position:absolute;right:1px;width:4px;border-radius:99px;background:var(--thumb);cursor:grab;touch-action:none;opacity:0;transition:opacity .25s ease}
.rr-thumb.show,.rr-thumb:hover,.rr-thumb:active{opacity:1;transition:opacity .08s ease}
.rr-thumb::before{content:"";position:absolute;inset:0 -4px}
.rr-live .rr-foot-slot{max-width:560px;margin:16px auto 0}
.rr-live .rr-foot{background:none;padding:0 17px;color:var(--faint)}
.rr-live .rr-sum{color:var(--muted)!important;font-weight:400}
.rr-live .rr-details>summary::after{color:var(--faint)}
.rr-tools{max-width:560px;margin:16px auto 0;display:flex;gap:6px;justify-content:flex-end}
.rr-tools a{text-decoration:none}
.rr-tools button,.rr-tools a{font:inherit;line-height:16px;font-size:11.5px;color:var(--faint);background:transparent;border:0;border-radius:6px;padding:3px 8px;cursor:pointer}
.rr-tools a:hover,.rr-tools button:hover{color:var(--ink);background:var(--chip)}
.rr-tools button:focus-visible,.rr-tools a:focus-visible{outline:2px solid var(--a0);outline-offset:1px}
.rr-row.enter,.rr-phase.enter{animation:rr-enter .16s ease-out both}
.rr-row.enter time,.rr-phase.enter h2{animation:rr-rise .16s ease-out both}
.rr-live .rr-badge{animation:rr-fade .14s ease-out both}
.rr-row.enter .rr-main{-webkit-mask:linear-gradient(100deg,#000 35%,rgba(0,0,0,.35) 50%,#000 65%) 100% 0/300% 100% no-repeat;mask:linear-gradient(100deg,#000 35%,rgba(0,0,0,.35) 50%,#000 65%) 100% 0/300% 100% no-repeat;animation:rr-sweep .34s .1s ease-out both,rr-rise .16s ease-out both}
@keyframes rr-enter{from{opacity:0;filter:blur(2px)}to{opacity:1;filter:blur(0)}}
@keyframes rr-rise{from{transform:translateY(4px)}to{transform:none}}
@keyframes rr-fade{from{opacity:0}to{opacity:1}}
@keyframes rr-halo{from{transform:scale(.7);opacity:0}to{transform:scale(1);opacity:.16}}
@keyframes rr-sweep{from{-webkit-mask-position:100% 0;mask-position:100% 0}to{-webkit-mask-position:0 0;mask-position:0 0}}
@keyframes rr-cell{0%{opacity:.25}50%{opacity:.9}100%{opacity:.45}}
@media (max-width:560px){.rr-row{grid-template-columns:var(--rr-gutter,39px) minmax(0,1fr)}.rr-gutter{grid-row:1/span 2}
.rr-row time{grid-column:2;padding:0 0 6px;line-height:18px}
.rr-head{flex-wrap:wrap;row-gap:2px}.rr-count{margin-left:auto}
.rr-task{order:3;flex:1 0 100%;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.rr-page .rr{padding:16px 10px 32px}}
@media (prefers-reduced-motion:reduce){.rr *,.rr *::before,.rr *::after{animation:none!important;transition:none!important}}
@media print{.rr-tools,.rr-jump,.rr-thumb{display:none}.rr-body{max-height:none;overflow:visible;-webkit-mask-image:none;mask-image:none}}
`;
