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
