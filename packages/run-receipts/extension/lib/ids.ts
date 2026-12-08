import { isAbsolute, relative, resolve } from "node:path";

/** eve session ids: letters, digits, `_` and `-`. Anything else is refused before it reaches a URL or a file name. */
export const SESSION_ID = /^[A-Za-z0-9_-]{6,128}$/;

export const isSessionId = (id: unknown): id is string => typeof id === "string" && SESSION_ID.test(id);

/** Join `name` onto `dir`, refusing anything that would land outside `dir`. */
export function containedPath(dir: string, name: string): string {
  const base = resolve(dir);
  const target = resolve(base, name);
  const rel = relative(base, target);
  if (!rel || rel.startsWith("..") || isAbsolute(rel)) throw new Error(`refusing to write outside ${base}: ${name}`);
  return target;
}

/**
 * Write `name` inside `dir`. The body goes to a fresh temp file (exclusive create, so a planted link is never
 * followed) and is renamed over the destination, which replaces a link at that name instead of writing through it.
 */
export async function writeContained(dir: string, name: string, body: string): Promise<void> {
  const { writeFile, rename, rm } = await import("node:fs/promises");
  const { randomBytes } = await import("node:crypto");
  const target = containedPath(dir, name);
  const tmp = `${target}.${randomBytes(6).toString("hex")}.tmp`;
  try {
    await writeFile(tmp, body, { flag: "wx" });
    await rename(tmp, target);
  } catch (err) {
    await rm(tmp, { force: true });
    throw err;
  }
}
