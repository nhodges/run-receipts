import type { Receipt } from "./types.ts";
import { formatDuration, formatTime, type RenderOptions } from "./render.ts";

/** Plain-text transcript: the same receipt, readable in a terminal, a PR comment or a chat thread. */
export function renderTranscript(r: Receipt, opts: RenderOptions = {}): string {
  const out: string[] = [];
  const agentName = (id: string) => r.agents.find((a) => a.id === id)?.name ?? id;
  const laneDepth = new Map<string, number>([["main", 0]]);
  for (const l of r.lanes) laneDepth.set(l.id, (laneDepth.get(l.parent) ?? 0) + 1);
  out.push(`RUN RECEIPT — ${r.task || "(no task)"}`);
  out.push(`${r.working ? "Working" : `${r.totals.events} events`} · ${formatDuration(r.totals.durationMs)} · session ${r.sessionId}${r.eveVersion ? ` · eve ${r.eveVersion}` : ""}`);
  let phase: string | undefined;
  const width = Math.max(8, ...r.agents.map((a) => a.name.length));
  for (const e of r.entries) {
    if (e.phase !== phase) {
      phase = e.phase;
      out.push("", phase.toUpperCase());
    }
    const depth = laneDepth.get(e.lane) ?? 1;
    const rail = depth === 0
      ? e.kind === "fork" ? "├┐" : e.kind === "merge" ? "├┘" : "│ "
      : "│" + " │".repeat(depth - 1) + (e.kind === "open" ? "○" : "●");
    // Minute resolution on every row, like the rendered receipt.
    const time = formatTime(e.at, opts).padStart(8);
    const mark = e.status === "failed" ? "✗" : e.status === "warning" ? "!" : e.status === "running" ? "…" : "·";
    const chips = e.chips.map((c) => (c.kind === "cmd" ? `\`${c.label}\`` : c.href ? `${c.label} <${c.href}>` : `[${c.label}]`)).join(" ");
    const diff = e.diff ? ` +${e.diff.added} -${e.diff.removed}` : "";
    const badge = e.badge ? ` (${e.badge.text})` : "";
    const text = e.kind === "open" ? "No return recorded" : [e.action, chips].filter(Boolean).join(" ");
    out.push(`${time} ${mark} ${rail} ${agentName(e.agent).padEnd(width)} ${text}${diff}${badge}`);
    if (e.quote) for (const q of e.quote.split("\n")) out.push(`${" ".repeat(time.length + 3)}${"│ ".padEnd(rail.length)} ${" ".repeat(width)}   “${q}”`.replace(/“(.*)”$/, (_m, t) => `“${t}”`));
    if (e.detail && (e.status === "failed" || e.status === "warning")) for (const q of e.detail.split("\n")) out.push(`${" ".repeat(time.length + 3)}${"│ ".padEnd(rail.length)} ${" ".repeat(width)}   ${q}`);
  }
  const t = r.totals;
  out.push("", "-".repeat(48));
  out.push(`Agents        ${r.agents.map((a) => a.name).join(", ")}`);
  const changed = t.filesChanged ?? [];
  const readOnly = t.files.filter((f) => !changed.includes(f));
  // Counted from file-tool calls (write_file, edit_file), not from a workspace diff.
  out.push(`Changed       ${changed.length ? changed.join(", ") : "none"} (via file tools)`);
  if (readOnly.length) out.push(`Only read     ${readOnly.join(", ")}`);
  if (t.added || t.removed) out.push(`Lines         +${t.added} -${t.removed} (via file tools)`);
  out.push(`Failed steps  ${t.failed} · warnings ${t.warnings}`);
  if (t.inputTokens || t.outputTokens) out.push(`Tokens        ${t.inputTokens} in / ${t.outputTokens} out`);
  if (t.costUsd !== undefined) out.push(`Cost          $${t.costUsd.toFixed(4)}`);
  if (t.models.length) out.push(`Model         ${t.models.join(", ")}`);
  out.push(`Outcome       ${r.working ? "in progress" : r.outcome ?? "settled"}`);
  // Tool output can carry terminal control sequences; a transcript pasted into a terminal must not run them.
  return out.join("\n").replace(/[\u0000-\u0008\u000b-\u001f\u007f-\u009f]/g, "") + "\n";
}
