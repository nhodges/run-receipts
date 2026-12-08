import { defineAgent } from "eve";
import { mockModel } from "eve/evals";
import { scripted } from "../../script";

export default defineAgent({
  description: "Reviews money-handling code for correctness risks.",
  model: mockModel({
    modelId: "scripted-reviewer",
    provider: "run-receipts-demo",
    respond: scripted([
      { calls: [{ id: "rv-grep", name: "bash", input: { command: "grep -rn \"parseFloat\\|Number(\" src" } }] },
      { calls: [{ id: "rv-read", name: "read_file", input: { path: "src/format.js" } }] },
      {
        calls: [{ id: "rv-note", name: "receipts__note", input: { text: "formatAmount still runs parseFloat on its input. Fine for display, but @billing should never feed its output back into totals. Left it out of this change." } }],
      },
      { reply: "One risk outside invoice.js: formatAmount uses parseFloat; display-only today." },
    ], { paceScale: 0.35 }),
  }),
});
