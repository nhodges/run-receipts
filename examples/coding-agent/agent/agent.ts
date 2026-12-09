import { defineAgent } from "eve";
import { mockModel } from "eve/evals";
import { scripted } from "./script";

const OLD_TOTAL = `export function subtotal(lines) {
  return lines.reduce((sum, line) => sum + line.price * line.qty, 0);
}

export function total(lines, { taxRate = 0 } = {}) {
  const net = subtotal(lines);
  return Number((net + net * taxRate).toFixed(2));
}`;

const CENTS_TOTAL = `import { toCents, fromCents } from "./money.js";

const lineCents = (line) => toCents(line.price) * line.qty;

export function subtotal(lines) {
  return fromCents(lines.reduce((sum, line) => sum + lineCents(line), 0));
}

export function total(lines, { taxRate = 0 } = {}) {
  const net = lines.reduce((sum, line) => sum + lineCents(line), 0);
  return fromCents(net + Math.round(net * taxRate));
}`;

const CENTS_TOTAL_FN = CENTS_TOTAL.slice(CENTS_TOTAL.indexOf("export function total"));

const INCLUSIVE_TOTAL_FN = `export function total(lines, { taxRate = 0, inclusive = false, breakdown = false } = {}) {
  const gross = lines.reduce((sum, line) => sum + lineCents(line), 0);
  const net = inclusive ? Math.round(gross / (1 + taxRate)) : gross;
  const tax = inclusive ? gross - net : Math.round(net * taxRate);
  if (breakdown) return { net: fromCents(net), tax: fromCents(tax), gross: fromCents(net + tax) };
  return fromCents(net + tax);
}`;

const MONEY = `// Money as integer cents, so sums never drift.
export const toCents = (amount) => Math.round((amount + Number.EPSILON) * 100);
export const fromCents = (cents) => cents / 100;
`;

export default defineAgent({
  model: mockModel({
    modelId: "scripted-coding-run",
    provider: "run-receipts-demo",
    // Beats (see script.ts): the sub-agents' steps are timed to fall between this agent's, one row per beat.
    // The receipts__phase steps add no row; they name the phase, and the two short ones are step boundaries
    // where eve hands this session its sub-agents' sessions (after the hand-off) and their results (before the merge).
    respond: scripted([
      {
        text: "Totals drift by a cent on some invoices. Looking for float math first.",
        calls: [
          { id: "phase-plan", name: "receipts__phase", input: { phase: "Plan" } },
          { id: "grep-floats", name: "bash", input: { command: "grep -rn toFixed src" } },
        ],
      },
      { calls: [{ id: "read-invoice", name: "read_file", input: { path: "src/invoice.js" } }] },
      {
        text: "Two independent jobs: an audit of the other money code, and docs for the new tax-inclusive mode.",
        calls: [
          { id: "ask-reviewer", name: "reviewer", input: { message: "Audit src/ for other floating-point money math and leave a note with anything risky." } },
          { id: "ask-docs", name: "docs", input: { message: "Document the tax-inclusive mode (inclusive: true, breakdown: true) in README.md." } },
        ],
      },
      { wait: 0.1, calls: [{ id: "phase-build", name: "receipts__phase", input: { phase: "Build" } }] },
      { wait: 2.9, calls: [{ id: "write-money", name: "write_file", input: { path: "src/money.js", content: MONEY } }] },
      { wait: 3, calls: [{ id: "phase-merge", name: "receipts__phase", input: { phase: "Build" } }] },
      { calls: [{ id: "edit-cents", name: "edit_file", input: { path: "src/invoice.js", edits: [{ oldText: OLD_TOTAL, newText: CENTS_TOTAL }] } }] },
      {
        calls: [
          { id: "phase-test", name: "receipts__phase", input: { phase: "Test" } },
          { id: "test-1", name: "bash", input: { command: "node --test" } },
        ],
      },
      {
        text: "The two failures are the tax-inclusive cases. Adding that mode on top of the cents math.",
        calls: [{ id: "edit-inclusive", name: "edit_file", input: { path: "src/invoice.js", edits: [{ oldText: CENTS_TOTAL_FN, newText: INCLUSIVE_TOTAL_FN }] } }],
      },
      { calls: [{ id: "test-2", name: "bash", input: { command: "node --test" } }] },
      { calls: [{ id: "open-pr", name: "open_pr", input: { title: "Fix cent drift in invoice totals; add tax-inclusive mode" } }] },
      { reply: "Invoice math now runs in integer cents, with a tax-inclusive mode. All 9 tests pass." },
    ], [
      [106, 31], [159, 7], [541, 73], [238, 8], [972, 54], [1847, 4],
      [993, 182], [1111, 7], [1695, 192], [1730, 7], [1858, 17], [1891, 54],
    ]),
  }),
});
