import { execFile } from "node:child_process";
import { randomUUID } from "node:crypto";
import { accessSync, constants, realpathSync } from "node:fs";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { promisify } from "node:util";
import { defineTool } from "eve/tools";
import { z } from "zod";
import { stageFiles } from "../../scripts/publish-files.mjs";
import { run } from "../workspace-tools";

const exec = promisify(execFile);
const repo = "nhodges/run-receipts-demo-shop";
const remote = `https://github.com/${repo}.git`;
const baseline = "71942396aaa8416c3086857671105250521ffe07";
const attempted = new Set<string>();

const systemDirectories = ["/usr/bin", "/usr/local/bin"];
function trustedExecutable(name: string) {
  for (const directory of systemDirectories) {
    try {
      const binary = realpathSync(join(directory, name));
      if (!systemDirectories.some(prefix => binary.startsWith(prefix + "/"))) continue;
      accessSync(binary, constants.X_OK);
      return binary;
    } catch {
      // Try the next fixed system location.
    }
  }
  throw new Error(`Install ${name} in a trusted system directory`);
}

const executables = { git: trustedExecutable("git"), gh: trustedExecutable("gh") };

async function command(binary: keyof typeof executables, args: string[]) {
  try {
    const { stdout } = await exec(executables[binary], args, {
      // Keep gh and Git helpers outside the agent's workspace.
      cwd: "/",
      timeout: 30_000,
      env: {
        PATH: systemDirectories.join(":"),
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
  availableInSubagents: false,
  description: "Commit changes to README.md and non-executable JavaScript files under src/ and test/ on a fresh agent/ branch, push to the demo shop, and open its pull request. Keep package.json unchanged and remove other workspace outputs before calling once after verification.",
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
        "-c", "credential.helper=", "-c", "core.bare=false", "-c", "core.hooksPath=/dev/null",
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
      const manifest = await git(snapshot, "show", `${baseline}:package.json`);
      await stageFiles(await run("inventory", {}), snapshot, path => run("snapshot", { path }), manifest);
      await git(snapshot, "add", "--all", "--", ".");
      await git(snapshot, "commit", "-m", title);
      await git(snapshot, "-c", `credential.helper=!${executables.gh} auth git-credential`, "push", remote, `${head}:${head}`);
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
