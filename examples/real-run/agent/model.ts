import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

const personal = createOpenAICompatible({
  name: "personal-cli",
  baseURL: `http://127.0.0.1:${process.env.REAL_RUN_MODEL_PORT ?? "11435"}/v1`,
  includeUsage: true,
});

export const model = personal("claude-fable-5-2");
export const modelContextWindowTokens = 64_000;
