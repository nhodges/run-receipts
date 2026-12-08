import { readFileSync, readdirSync, writeFileSync, existsSync, mkdirSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import assert from "node:assert/strict";
import { parseNdjson } from "../extension/lib/ndjson.ts";
import type { SessionStream } from "../extension/lib/types.ts";

export const here = dirname(fileURLToPath(import.meta.url));

export function loadDir(name: string): SessionStream[] {
  const dir = join(here, "fixtures", name);
  return readdirSync(dir)
    .filter((f) => f.endsWith(".ndjson"))
    .sort()
    .map((f) => ({ sessionId: f.replace(/\.ndjson$/, ""), records: parseNdjson(readFileSync(join(dir, f), "utf8")) }));
}

/** Compare against test/golden/<name>; UPDATE_GOLDEN=1 rewrites it. */
export function golden(name: string, actual: string) {
  const path = join(here, "golden", name);
  if (process.env.UPDATE_GOLDEN || !existsSync(path)) {
    mkdirSync(dirname(path), { recursive: true });
    writeFileSync(path, actual);
    if (!process.env.UPDATE_GOLDEN) throw new Error(`golden ${name} was missing; wrote it — review and re-run`);
    return;
  }
  assert.equal(actual, readFileSync(path, "utf8"), `golden ${name} differs (UPDATE_GOLDEN=1 to accept)`);
}

/** Build a stream from compact fact specs: [type, data, scope?], one stored line each, 1 s apart. */
export function stream(sessionId: string, facts: Array<[string, any, any?]>, start = Date.parse("2026-12-08T09:12:00Z")): SessionStream {
  return {
    sessionId,
    records: facts.map(([type, data, scope], i) => ({ at: new Date(start + i * 1000).toISOString(), facts: [{ type, data, scope: scope ?? null }] })),
  };
}
