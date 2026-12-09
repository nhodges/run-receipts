import { defineAgent } from "eve";
import { mockModel } from "eve/evals";
import { scripted } from "../../script";

const OLD = "## Usage\n";
const NEW = `## Usage

Amounts are computed in integer cents, so long invoices never drift.

### Tax-inclusive prices

Pass \`inclusive: true\` when line prices already include tax, and
\`breakdown: true\` to get \`{ net, tax, gross }\` instead of a number.
`;

export default defineAgent({
  description: "Writes and updates project documentation.",
  model: mockModel({
    modelId: "scripted-docs",
    provider: "run-receipts-demo",
    respond: scripted([
      { wait: 1, calls: [{ id: "dc-read", name: "read_file", input: { path: "README.md" } }] },
      { wait: 3, calls: [{ id: "dc-edit", name: "edit_file", input: { path: "README.md", edits: [{ oldText: OLD, newText: NEW }] } }] },
      { wait: 1.5, reply: "README now documents cents math and the tax-inclusive mode." },
    ], [[123, 5], [175, 79], [187, 15]]),
  }),
});
