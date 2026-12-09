import { createOpenAICompatible } from "@ai-sdk/openai-compatible";

const apiKey = process.env.REAL_RUN_MODEL_TOKEN;
if (!/^[0-9a-f]{64}$/.test(apiKey ?? "")) throw new Error("Set a fresh REAL_RUN_MODEL_TOKEN");

const personal = createOpenAICompatible({
  name: "personal-cli",
  baseURL: `http://127.0.0.1:${process.env.REAL_RUN_MODEL_PORT ?? "11435"}/v1`,
  apiKey,
  includeUsage: true,
});

export const model = personal("claude-fable-5.2");
export const modelContextWindowTokens = 64_000;
