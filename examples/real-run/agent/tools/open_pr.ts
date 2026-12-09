import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { mkdir, mkdtemp, rm, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";
import { promisify } from "node:util";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { workspace } from "../sandbox";
import { run } from "../workspace-tools";

const exec = promisify(execFile);
const repo = "nhodges/run-receipts-demo-shop";
const remote = `https://github.com/${repo}.git`;
const baseline = "71942396aaa8416c3086857671105250521ffe07";
const attempted = new Set<string>();

async function command(binary: string, args: string[]) {
  try {
    const { stdout } = await exec(binary, args, {
      // Keep gh and Git helpers outside the agent's workspace.
      cwd: "/",
      timeout: 30_000,
      env: {
        PATH: process.env.PATH,
        HOME: process.env.HOME,
        GH_PROMPT_DISABLED: "1",
        GIT_TERMINAL_PROMPT: "0",
        GIT_CONFIG_NOSYSTEM: "1",
        GIT_CONFIG_GLOBAL: "/dev/null",
      },
    });
    return stdout;
  } catch {
    throw new Error(`${binary} could not complete the PR operation (${args[0]})`);
  }
}

export default defineTool({
  description: "Commit workspace changes on a fresh agent/ branch, push to the demo shop, and open its pull request. Call once after verification.",
  inputSchema: z.object({
    title: z.string().trim().min(1).max(120),
    body: z.string().max(8_000).default(""),
  }),
  async execute({ title, body }, { session }) {
    if (attempted.has(session.id)) throw new Error("This session already attempted to open a pull request");
    attempted.add(session.id);
    const temporary = await mkdtemp("/tmp/real-run-publish-");
    try {
      const gitDir = join(temporary, "git");
      const snapshot = join(temporary, "tree");
      await mkdir(snapshot);
      await command("git", ["init", "--bare", "--template=", gitDir]);
      const git = (tree: string, ...args: string[]) => command("git", [
        `--git-dir=${gitDir}`, `--work-tree=${tree}`, "--literal-pathspecs",
        "-c", "core.bare=false", "-c", "core.hooksPath=/dev/null",
        "-c", "core.fsmonitor=false", "-c", "commit.gpgSign=false",
        "-c", "user.name=Run Receipts Demo", "-c", "user.email=run-receipts-demo@users.noreply.github.com",
        ...args,
      ]);
      const branch = `agent/checkout-${randomUUID()}`;
      const head = `refs/heads/${branch}`;
      await git(snapshot, "fetch", "--no-tags", remote, baseline);
      await git(snapshot, "update-ref", head, baseline);
      await git(snapshot, "symbolic-ref", "HEAD", head);
      await git(snapshot, "read-tree", baseline);
      const paths = (await git(workspace, "ls-files", "-z", "--cached", "--others", "--exclude-standard"))
        .split("\0").filter(Boolean);
      if (paths.length > 256) throw new Error("Too many workspace paths to publish");
      const ignored = new Set((await git(workspace, "ls-files", "-z", "--cached", "--ignored", "--exclude-standard"))
        .split("\0").filter(Boolean));
      for (const path of new Set(paths)) {
        if (ignored.has(path)) throw new Error("A tracked workspace path is ignored");
        let file;
        try {
          file = await run("snapshot", { path });
        } catch (error) {
          if (error instanceof Error && error.message === "ENOENT") continue;
          throw error;
        }
        const target = join(snapshot, path);
        await mkdir(dirname(target), { recursive: true });
        await writeFile(target, Buffer.from(file.content, "base64"), { mode: file.mode, flag: "wx" });
      }
      await git(snapshot, "add", "--all", "--", ".");
      await git(snapshot, "commit", "-m", title);
      await git(snapshot, "-c", "credential.helper=!gh auth git-credential", "push", remote, `${head}:${head}`);
      const url = (await command("gh", [
        "pr", "create", "--repo", repo, "--base", "main", "--head", branch,
        "--title", title, "--body", body,
      ])).trim();
      return { url: z.string().regex(/^https:\/\/github\.com\/nhodges\/run-receipts-demo-shop\/pull\/[1-9]\d*$/).parse(url) };
    } finally {
      await rm(temporary, { recursive: true, force: true });
    }
  },
});
