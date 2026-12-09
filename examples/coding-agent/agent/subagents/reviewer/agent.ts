import { defineAgent } from "eve";
import { mockModel } from "eve/evals";
import { scripted } from "../../script";

export default defineAgent({
  description: "Reviews money-handling code for correctness risks.",
  model: mockModel({
    modelId: "scripted-reviewer",
    provider: "run-receipts-demo",
    respond: scripted([
      { wait: 2, calls: [{ id: "rv-grep", name: "bash", input: { command: "grep -rn parseFloat src" } }] },
      {
        wait: 3,
        calls: [{ id: "rv-note", name: "receipts__note", input: { text: "formatAmount still runs parseFloat. Fine for display, but @billing should never feed its output back into totals." } }],
      },
      { wait: 0.5, reply: "One risk outside invoice.js: formatAmount uses parseFloat; display-only today." },
    ], [[142, 13], [386, 48], [256, 20]]),
  }),
});
