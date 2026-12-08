/** All receipt styling, inlined into every page. No fonts or images are fetched. */
export const RECEIPT_CSS = String.raw`
:root{color-scheme:light dark}
.rr{--bg:#f6f6f4;--card:#fff;--ink:#17171a;--muted:#6d6d75;--faint:#737380;--line:#e7e7e3;--chip:#f1f1ee;--chip-ink:#2a2a30;
--note:#f4f4f1;--fail:#b4332c;--fail-bg:#fde9e7;--warn:#8a5a0a;--warn-bg:#fdf3e1;--ok:#1b6e41;--ok-bg:#e5f5ec;--add:#1b6e41;--del:#b4332c;--mention:#2563eb;
--a0:#2f6bff;--a1:#8b5cf6;--a2:#c026d3;--a3:#0d9488;--a4:#d97706;--a5:#4f46e5;--knock:var(--card);
font:14px/1.45 ui-sans-serif,system-ui,-apple-system,"Segoe UI",Inter,Roboto,sans-serif;color:var(--ink)}
.rr[data-theme=dark] .rr-note,.dark .rr .rr-note{box-shadow:inset 0 0 0 1px rgba(255,255,255,.06)}
.rr[data-theme=dark],.dark .rr{--bg:#0c0c0e;--card:#151518;--ink:#eaeaf0;--muted:#a6a6b0;--faint:#8e8e99;--line:#26262b;--chip:#222227;--chip-ink:#dcdce0;
--note:#232327;--fail:#ff6b61;--fail-bg:#3a1714;--warn:#f0b44c;--warn-bg:#33260f;--ok:#4cc38a;--ok-bg:#10291c;--add:#4cc38a;--del:#ff7b72;--mention:#7aa7ff;
--a0:#4d82ff;--a1:#a78bfa;--a2:#e879f9;--a3:#2dd4bf;--a4:#fbbf24;--a5:#818cf8}
@media (prefers-color-scheme:dark){.rr:not([data-theme=light]){--bg:#0c0c0e;--card:#151518;--ink:#eaeaf0;--muted:#a6a6b0;--faint:#8e8e99;--line:#26262b;--chip:#222227;--chip-ink:#dcdce0;
--note:#232327;--fail:#ff6b61;--fail-bg:#3a1714;--warn:#f0b44c;--warn-bg:#33260f;--ok:#4cc38a;--ok-bg:#10291c;--add:#4cc38a;--del:#ff7b72;--mention:#7aa7ff;
--a0:#4d82ff;--a1:#a78bfa;--a2:#e879f9;--a3:#2dd4bf;--a4:#fbbf24;--a5:#818cf8}}
body.rr-page{margin:0;background:var(--bg);min-height:100vh}
.rr-page .rr{background:var(--bg);padding:32px 16px 48px;min-height:100vh;box-sizing:border-box}
.rr-card{border-color:var(--line);max-width:720px;margin:0 auto;background:var(--card);border:1px solid var(--line);border-radius:16px;box-shadow:0 1px 2px rgba(0,0,0,.04),0 8px 24px -12px rgba(0,0,0,.12);overflow:hidden}
.rr-head{display:flex;align-items:baseline;gap:10px;padding:16px 20px 10px}
.rr:not(.rr-live) .rr-card{overflow:clip}.rr:not(.rr-live) .rr-head{position:sticky;top:0;z-index:2;background:var(--card);border-bottom:1px solid var(--line)}
.rr-head h1{font-size:15px;font-weight:650;margin:0;letter-spacing:-.01em;white-space:nowrap}
.rr-task{color:var(--muted);flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.rr-count{color:var(--muted);font-size:13px;white-space:nowrap;font-variant-numeric:tabular-nums}
.rr-count.is-working{background:linear-gradient(90deg,var(--muted) 0%,var(--ink) 50%,var(--muted) 100%);background-size:200% 100%;-webkit-background-clip:text;background-clip:text;color:transparent;animation:rr-shimmer 1.6s linear infinite}
.rr-body{position:relative;max-height:var(--rr-max,560px);overflow:auto;scrollbar-width:thin;padding:0 20px 14px;outline:none}
.rr-body:focus-visible{box-shadow:inset 0 0 0 2px var(--a0)}
.rr-fade .rr-body[data-top],.rr-fade .rr-body[data-below]{--ft:0px;--fb:0px;-webkit-mask-image:linear-gradient(to bottom,transparent 0,#000 var(--ft),#000 calc(100% - var(--fb)),transparent 100%);mask-image:linear-gradient(to bottom,transparent 0,#000 var(--ft),#000 calc(100% - var(--fb)),transparent 100%)}
.rr-fade .rr-body[data-top]{--ft:22px}.rr-fade .rr-body[data-below]{--fb:22px}
.rr-list{list-style:none;margin:0;padding:0}
.rr-row{display:grid;grid-template-columns:var(--rr-gutter,22px) minmax(0,1fr) auto;column-gap:10px;position:relative;min-height:36px}
.rr-gutter{position:relative}
.rr-gutter svg{position:absolute;inset:0;width:100%;height:100%;overflow:visible}
.rr-gutter line,.rr-gutter path{fill:none;stroke-width:1.5;stroke-linecap:round}
.rr-gutter .rail{opacity:.6}.rr-row.enter .rail.seg-new,.rr-row:last-child .rail{opacity:1}
.rr-main{padding:6px 0 6px;min-width:0}
.rr-line{margin:0;line-height:24px}
.rr-row time.same{opacity:0}.rr-row:hover time.same,.rr-row:focus-within time.same{opacity:.6}
.rr-row time{color:var(--faint);font-size:12.5px;line-height:24px;padding-top:6px;white-space:nowrap;font-variant-numeric:tabular-nums}
.rr-phase{display:grid;grid-template-columns:var(--rr-gutter,22px) 1fr;column-gap:10px;min-height:34px}
.rr-phase h2{margin:0;font-size:12px;line-height:16px;font-weight:560;color:var(--muted);padding:16px 0 6px;letter-spacing:.02em}
.rr-mark{--c:var(--faint);display:inline-flex;align-items:center;justify-content:center;width:16px;height:16px;border-radius:5px;background:color-mix(in srgb,var(--c) 15%,var(--card));color:color-mix(in srgb,var(--c) 70%,var(--ink));box-shadow:inset 0 0 0 1px color-mix(in srgb,var(--c) 30%,transparent);font-size:9.5px;font-weight:720;line-height:1;vertical-align:middle;position:relative;top:-1px;margin-right:7px}
.rr-agent{font-weight:600}
.rr-act{color:var(--muted)}
.rr-chip{display:inline-flex;align-items:center;gap:5px;max-width:100%;background:var(--chip);color:var(--chip-ink);border-radius:6px;padding:0 6px;line-height:22px;font-size:13px;vertical-align:baseline;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;text-decoration:none;border:1px solid transparent}
.rr-chip svg{flex:none;width:13px;height:13px;stroke:currentColor;fill:none;stroke-width:1.6;opacity:.75}
.rr-chip.k-cmd,.rr-chip.k-query{font-family:ui-monospace,SFMono-Regular,Menlo,monospace;font-size:12px}
.rr-chip.k-agent{--c:var(--faint);color:color-mix(in srgb,var(--c) 62%,var(--ink));background:color-mix(in srgb,var(--c) 10%,var(--chip));border-color:color-mix(in srgb,var(--c) 22%,transparent)}
a.rr-chip:hover{border-color:var(--line)}
a.rr-chip:focus-visible{outline:2px solid var(--a0);outline-offset:1px}
.rr-diff{font-variant-numeric:tabular-nums;font-size:13px;white-space:nowrap}
.rr-diff ins{color:var(--add);text-decoration:none}.rr-diff del{color:var(--del);text-decoration:none;margin-left:4px}
.rr-badge{display:inline-block;border-radius:999px;padding:0 7px;line-height:22px;font-size:12.5px;font-weight:560;white-space:nowrap}
.rr-badge.fail{color:var(--fail);background:var(--fail-bg)}.rr-badge.warn{color:var(--warn);background:var(--warn-bg)}.rr-badge.ok{color:var(--ok);background:var(--ok-bg)}
.rr-aside{margin:0 0 2px;color:var(--muted);font-size:13px;line-height:19px;max-inline-size:64ch;overflow-wrap:anywhere}
.rr-aside .m{color:var(--mention)}
.rr-note{margin:4px 0 2px;padding:7px 11px;max-inline-size:64ch;background:var(--note);border-radius:8px;color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere;font-size:13.5px}
.rr-note .m{color:var(--mention);font-weight:550}.rr-note code{font-family:ui-monospace,Menlo,monospace;font-size:12.5px}
.rr-row.s-running .rr-line{color:var(--muted)}
.rr-row.s-failed .rr-main{background:color-mix(in srgb,var(--fail) 7%,transparent);border-radius:8px;box-shadow:inset 3px 0 0 var(--fail);padding-inline:12px 8px;margin-inline:-12px -8px}
.rr-row.s-running .rr-main{background:linear-gradient(100deg,transparent 30%,color-mix(in srgb,var(--a0) 8%,transparent) 50%,transparent 70%) no-repeat;background-size:200% 100%;animation:rr-sweep 1.8s ease-in-out infinite}
.rr-row.k-open .rr-line{color:var(--faint);font-style:italic}
.rr-gutter .dash{stroke-dasharray:3 3}
.rr-dot{stroke:var(--knock);stroke-width:2}
.rr-halo{fill:none;stroke-width:1.5;opacity:.5;transform-box:fill-box;transform-origin:center;animation:rr-halo 1.4s ease-out infinite}
.rr-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
.rr-empty{color:var(--faint);padding:18px 0 8px;margin:0}
.rr-status{margin:0 20px 10px;padding:8px 12px;border-radius:10px;font-size:13px;line-height:1.4;background:var(--chip);color:var(--muted);border:1px solid var(--line)}
.rr-status.warn{background:var(--warn-bg);color:var(--warn);border-color:transparent}
.rr-status.bad{background:var(--fail-bg);color:var(--fail);border-color:transparent}
.rr-status[hidden]{display:none}
.rr-jump{position:sticky;bottom:6px;margin-left:auto;display:none;border:1px solid var(--line);background:var(--card);color:var(--ink);border-radius:999px;font:inherit;font-size:12.5px;padding:3px 10px;cursor:pointer;box-shadow:0 2px 8px rgba(0,0,0,.08)}
.rr-jump.show{display:block}
.rr [hidden]{display:none!important}
.rr-foot{margin:0;padding:14px 20px 16px;font:12.5px/1.6 ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--muted);background:repeating-linear-gradient(90deg,var(--line) 0 6px,transparent 6px 12px) top/100% 1px no-repeat}
.rr-sum{flex:1;min-width:0;margin:0 0 8px!important;font-family:inherit;text-align:left!important;color:var(--ink)!important;text-transform:none!important;letter-spacing:0!important;font-size:12.5px!important;font-weight:600}
.rr-details>summary{cursor:pointer;list-style:none;display:flex;align-items:center;gap:6px}.rr-details>summary::-webkit-details-marker{display:none}
.rr-details>summary::after{content:"Run details";margin-left:auto;flex:none;white-space:nowrap;font-weight:450;color:var(--muted)}.rr-details[open]>summary::after{content:"Hide"}
.rr-details:not([open])>summary{margin:0!important}
.rr-more{margin:4px 0 2px;font-size:12.5px}.rr-more>summary{cursor:pointer;color:var(--muted);width:max-content}
.rr-more pre{margin:4px 0 0;padding:7px 10px;max-inline-size:64ch;overflow:auto;background:var(--note);border-radius:8px;font:12px/18px ui-monospace,SFMono-Regular,Menlo,monospace;color:var(--ink);white-space:pre-wrap;overflow-wrap:anywhere}
.rr-foot dl{display:grid;grid-template-columns:auto minmax(0,1fr);gap:0;margin:0}
.rr-foot dt{color:var(--muted);padding-right:18px}.rr-foot dd{margin:0;color:var(--ink);text-align:right;overflow-wrap:anywhere;white-space:pre-line}
.rr-foot .rr-total{border-top:1px dashed var(--line);margin-top:6px;padding-top:6px}
.rr-foot p{margin:10px 0 0;text-align:center;color:var(--faint);letter-spacing:.02em;font-size:11.5px;overflow-wrap:anywhere}
.rr-live .rr-card{display:flex;flex-direction:column;max-height:calc(100vh - 112px)}
.rr-live .rr-head-slot{flex:none}.rr-live .rr-foot-slot{flex:0 1 auto;min-height:0;overflow:auto}.rr-live .rr-body{flex:0 8 auto;min-height:64px}
.rr-tools{max-width:720px;margin:12px auto 0;display:flex;gap:8px;justify-content:flex-end}
.rr-tools a{text-decoration:none}
.rr-tools button,.rr-tools a{font:inherit;line-height:18px;font-size:12.5px;color:var(--muted);background:transparent;border:1px solid var(--faint);border-radius:8px;padding:4px 10px;cursor:pointer}
.rr-tools a:hover,.rr-tools button:hover{color:var(--ink)}
.rr-tools button:focus-visible,.rr-tools a:focus-visible{outline:2px solid var(--a0);outline-offset:1px}
.rr-row.enter{animation:rr-enter .38s cubic-bezier(.2,.7,.2,1) both}
.rr-row.enter .rr-gutter .seg-new{filter:drop-shadow(0 0 3px currentColor);stroke-dasharray:200;stroke-dashoffset:200;animation:rr-draw .42s ease-out forwards}
.rr-spark{animation:rr-spark .5s ease-out forwards}
@keyframes rr-enter{from{opacity:0;transform:translateY(6px)}to{opacity:1;transform:none}}
@keyframes rr-draw{to{stroke-dashoffset:0}}
@keyframes rr-spark{0%{opacity:1;r:3.5}100%{opacity:0;r:7}}
@keyframes rr-halo{0%{transform:scale(.7);opacity:.7}100%{transform:scale(1.9);opacity:0}}
@keyframes rr-shimmer{to{background-position:-200% 0}}
@keyframes rr-sweep{0%{background-position:150% 0}100%{background-position:-50% 0}}
@media (max-width:560px){.rr-row{grid-template-columns:var(--rr-gutter,22px) minmax(0,1fr)}.rr-gutter{grid-row:1/span 2}
.rr-row time.same{display:none}.rr-row time{grid-column:2;padding:0 0 6px;line-height:18px}
.rr-head{flex-wrap:wrap;row-gap:2px;padding:14px 16px 8px}.rr-count{margin-left:auto}
.rr-task{order:3;flex:1 0 100%;white-space:normal;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical}
.rr-body{padding:0 14px 12px}.rr-foot{padding:12px 16px 14px}.rr-page .rr{padding:16px 10px 32px}}
@media (prefers-reduced-motion:reduce){.rr *,.rr *::before,.rr *::after{animation:none!important;transition:none!important}.rr-count.is-working{color:var(--muted);background:none}}
@media print{.rr-tools,.rr-jump{display:none}.rr-body{max-height:none;overflow:visible;-webkit-mask-image:none;mask-image:none}}
`;
