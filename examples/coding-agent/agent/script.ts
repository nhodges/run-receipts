import type { MockModelRequest, MockModelResponse } from "eve/evals";

export type Step = {
  text?: string;
  calls?: Array<{ id: string; name: string; input: unknown }>;
  reply?: string;
  /** How long the "model" thinks before this step, in beats (1 beat = DEMO_PACE_MS). Default 1. */
  wait?: number;
};

const pace = () => Number(process.env.DEMO_PACE_MS ?? 0);
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * A deterministic "model": plays the next step whose calls haven't returned yet.
 * Tools are real (file edits and `node --test` run on the fixture repo); only the decisions are scripted.
 * With DEMO_PACE_MS set, each step waits its `wait` beats first, so the three agents' rows land one per beat.
 * Explicit token counts preserve the original coding receipt's per-agent usage
 * budgets across prompt formatting, checkout paths and real tool output.
 */
export function scripted(steps: Step[], tokens: readonly (readonly [input: number, output: number])[]) {
  if (steps.length !== tokens.length) throw new Error("Every scripted step needs token usage");
  return async ({ toolResults }: MockModelRequest): Promise<MockModelResponse> => {
    const done = new Set(toolResults.map((r) => r.id.replace(/#\d+$/, "")));
    const pending = steps.findIndex((step) => step.calls?.some((call) => !done.has(call.id)));
    const index = pending < 0 ? steps.length - 1 : pending;
    const next = steps[index]!;
    const [inputTokens, outputTokens] = tokens[index]!;
    const usage = { inputTokens, outputTokens };
    if (pace()) await sleep(pace() * (next.wait ?? 1));
    if (!next.calls) return { text: next.reply ?? next.text ?? "Done.", usage };
    return { text: next.text, usage, toolCalls: next.calls.filter((c) => !done.has(c.id)).map((c) => ({ id: c.id, name: c.name, input: c.input })) };
  };
}
