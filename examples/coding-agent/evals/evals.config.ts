import { cp, mkdir, mkdtemp, rm } from "node:fs/promises";
import { join } from "node:path";
import { defineEvalConfig } from "eve/evals";

export default defineEvalConfig({
  async setup() {
    const state = join(process.cwd(), ".eve");
    await mkdir(state, { recursive: true });
    const scratch = await mkdtemp(join(state, "receipt-eval-"));
    try {
      const workspace = join(scratch, "workspace");
      await cp(join(process.cwd(), "fixture"), workspace, { recursive: true });
      process.env.DEMO_WORKSPACE = workspace;
      process.env.DEMO_RECEIPTS_DIR = join(scratch, "receipts");
      process.env.DEMO_PACE_MS = "0";
      process.env.DEMO_TIME_SCALE = "";
      return scratch;
    } catch (error) {
      await rm(scratch, { recursive: true, force: true });
      throw error;
    }
  },
  async teardown(scratch) {
    if (scratch) await rm(scratch, { recursive: true, force: true });
  },
});
