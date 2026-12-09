import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { promisify } from "node:util";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { gitDir, workspace } from "../sandbox";

const exec = promisify(execFile);
const repo = "nhodges/run-receipts-demo-shop";
const remote = `https://github.com/${repo}.git`;
let opening = false;
let branch: string | undefined;
let url: string | undefined;

async function command(binary: string, args: string[]) {
  try {
    const { stdout } = await exec(binary, args, {
      cwd: workspace,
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
    return stdout.trim();
  } catch {
    throw new Error(`${binary} could not complete the PR operation`);
  }
}

const git = (...args: string[]) => command("git", [
  `--git-dir=${gitDir}`, `--work-tree=${workspace}`,
  "-c", "core.hooksPath=/dev/null", "-c", "commit.gpgSign=false", ...args,
]);

const pullUrl = z.string().regex(/^https:\/\/github\.com\/nhodges\/run-receipts-demo-shop\/pull\/[1-9]\d*$/);

export default defineTool({
  description: "Commit workspace changes on an agent/ branch, push to the demo shop, and open its pull request.",
  inputSchema: z.object({
    title: z.string().trim().min(1).max(120),
    body: z.string().max(8_000).default(""),
  }),
  async execute({ title, body }) {
    if (url) return { url };
    if (opening) throw new Error("A pull request operation is already running");
    opening = true;
    try {
      if (await git("remote", "get-url", "origin") !== remote) {
        throw new Error("Expected the authorized demo shop clone");
      }
      if (!branch) {
        if (!(await git("status", "--porcelain"))) throw new Error("No workspace changes to commit");
        const next = `agent/checkout-${randomUUID().slice(0, 8)}`;
        await git("switch", "-c", next, "main");
        branch = next;
      }
      const head = `refs/heads/${branch}`;
      if (await git("rev-parse", head) === await git("rev-parse", "refs/heads/main")) {
        await git("add", "--all", "--", ".");
        await git("commit", "-m", title);
      }
      await git("-c", "credential.helper=!gh auth git-credential", "push", remote, `${head}:${head}`);
      // Find an existing PR when recovering from an interrupted gh invocation.
      const existing = await command("gh", [
        "pr", "list", "--repo", repo, "--base", "main", "--head", branch,
        "--state", "all", "--json", "url", "--jq", ".[0].url // empty",
      ]);
      url = pullUrl.parse(existing || await command("gh", [
        "pr", "create", "--repo", repo, "--base", "main", "--head", branch,
        "--title", title, "--body", body,
      ]));
      return { url };
    } finally {
      opening = false;
    }
  },
});
