import { defineTool } from "eve/tools";
import { z } from "zod";

export default defineTool({
  description:
    "Mark the phase of work you are starting (for example Plan, Build, Test, Review) so the run receipt groups your steps under it. Optional: phases are inferred when you don't call this; once you do, the phase changes only when you call it again.",
  inputSchema: z.object({ phase: z.string().min(1).max(24) }),
  async execute({ phase }) {
    return { runReceipts: "phase" as const, phase };
  },
});
