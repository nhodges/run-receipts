import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Leave a short note on the run receipt for the people reviewing this run: a decision, a trade-off, or something they should check. Use @name to mention someone. Does not change anything else.",
  inputSchema: z.object({ text: z.string().min(1).max(600) }),
  async execute({ text }) {
    return { runReceipts: "note" as const, text };
  },
});
