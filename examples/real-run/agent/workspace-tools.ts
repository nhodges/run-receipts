import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { workspace, shell, sandboxEnv } from "./sandbox";

const exec = promisify(execFile);
const path = z.string().min(1).max(4096);
const text = z.string().max(128 * 1024);

export async function run(kind: "read" | "write" | "edit" | "snapshot" | "inventory", input: object) {
  const child = exec(shell, ["--workspace-file", kind], {
    cwd: workspace, env: sandboxEnv, timeout: 10_000, maxBuffer: 2 * 1024 * 1024,
  });
  child.child.stdin?.on("error", () => {});
  child.child.stdin?.end(JSON.stringify(input));
  try {
    const result = JSON.parse((await child).stdout);
    if (result.error) return Promise.reject(new Error(result.error));
    return result;
  } catch {
    throw new Error("Workspace file operation failed");
  }
}

export const readFile = defineTool({
  description: "Read a small workspace file using a workspace-relative path and optional one-based line range.",
  inputSchema: z.object({ path, offset: z.number().int().positive().optional(), limit: z.number().int().positive().optional() }),
  execute: input => run("read", input),
});

export const writeFile = defineTool({
  description: "Write a small file at a workspace-relative path with an existing parent directory.",
  inputSchema: z.object({ path, content: text }),
  execute: input => run("write", input),
});

export const editFile = defineTool({
  description: "Replace exact, unique text matches in a small workspace file using a workspace-relative path.",
  inputSchema: z.object({ path, edits: z.array(z.object({ oldText: text.min(1), newText: text })).min(1).max(32) }),
  execute: input => run("edit", input),
});
