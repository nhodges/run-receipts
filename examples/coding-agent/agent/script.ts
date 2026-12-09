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
 */
export function scripted(steps: Step[]) {
  return async ({ toolResults }: MockModelRequest): Promise<MockModelResponse | string> => {
    const done = new Set(toolResults.map((r) => r.id.replace(/#\d+$/, "")));
    const next = steps.find((s) => s.calls?.some((c) => !done.has(c.id))) ?? steps[steps.length - 1]!;
    if (pace()) await sleep(pace() * (next.wait ?? 1));
    if (!next.calls) return next.reply ?? next.text ?? "Done.";
    return { text: next.text, toolCalls: next.calls.filter((c) => !done.has(c.id)).map((c) => ({ id: c.id, name: c.name, input: c.input })) };
  };
}
