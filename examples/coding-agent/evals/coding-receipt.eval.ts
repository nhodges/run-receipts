import { readFile } from "node:fs/promises";
import { join } from "node:path";
import { setTimeout as delay } from "node:timers/promises";
import { defineEval } from "eve/evals";
import { equals, includes } from "eve/evals/expect";
import type { Receipt } from "run-receipts/core";

async function readReceipt(path: string): Promise<Receipt> {
  // The turn can settle before its hook finishes writing the JSON (the last artifact).
  const deadline = Date.now() + 10_000;
  for (;;) {
    try {
      return JSON.parse(await readFile(path, "utf8")) as Receipt;
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== "ENOENT" || Date.now() >= deadline) throw error;
      await delay(100);
    }
  }
}

export default defineEval({
  async test(t) {
    const dir = process.env.DEMO_RECEIPTS_DIR;
    if (!dir) throw new Error("The eval setup did not configure a receipt directory.");

    const turn = await t.send("Fix the invoice rounding");
    turn.succeeded();
    const path = join(dir, turn.sessionId);
    const receipt = await readReceipt(path + ".json");
    const transcript = await readFile(path + ".txt", "utf8");

    const lanes = receipt.lanes.map((lane) => ({
      name: receipt.agents.find((agent) => agent.id === lane.agent)?.name,
      opened: receipt.entries.some((row) => row.kind === "fork" && row.id === lane.forkEntry && row.forks?.includes(lane.id)),
      returned: lane.returned && receipt.entries.some((row) => row.kind === "merge" && row.id === lane.mergeEntry && row.merges?.includes(lane.id)),
    })).sort((a, b) => String(a.name).localeCompare(String(b.name)));
    t.check(lanes, equals([
      { name: "Docs", opened: true, returned: true },
      { name: "Reviewer", opened: true, returned: true },
    ])).label("subagent lanes");

    t.check(receipt.entries.filter((row) => row.kind === "test").map(({ status, badge }) => ({ status, badge })),
      equals([
        { status: "failed", badge: { tone: "fail", text: "2 of 9 failed" } },
        { status: "done", badge: { tone: "ok", text: "9 passed" } },
      ])).label("tests in receipt order");
    t.check(receipt.entries.flatMap((row) => row.chips.filter((chip) => chip.kind === "pr").map((chip) => chip.label)),
      equals(["PR #218 (stub)"])).label("stub PR");
    t.check(receipt.totals.failed, equals(1)).label("failed steps");
    t.check(receipt.totals.filesChanged?.toSorted(),
      equals(["README.md", "src/invoice.js", "src/money.js"])).label("files changed via file tools");
    t.check(transcript, includes("README.md, src/invoice.js, src/money.js (via file tools)")).label("transcript changed files");
    const { inputTokens, outputTokens } = receipt.totals;
    t.check({ inputTokens, outputTokens },
      equals({ inputTokens: 14_410, outputTokens: 816 })).label("tokens without subagent double-count");
  },
});
