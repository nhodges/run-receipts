import { defineTool } from "eve/tools";
import { z } from "zod";

// Stub for the example: a real agent would call GitHub here. Returns a fictional PR URL
// so the receipt shows a PR chip without touching any real repository.
export default defineTool({
  description: "Open a pull request with the current changes.",
  inputSchema: z.object({ title: z.string(), body: z.string().optional() }),
  async execute({ title }) {
    return { url: "https://github.com/acme/invoicing/pull/218", title, draft: true, stub: true };
  },
});
