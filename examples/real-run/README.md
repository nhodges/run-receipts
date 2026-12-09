# Unscripted checkout fix

Eve received one issue: “Checkout totals are wrong for orders with a discount code. Fix it, make the tests pass, and open a PR.” Claude Fable 5.2 chose the commands, interpreted the failed test, edited the checkout code, verified it, and invoked `open_pr`. The real PR is open from the `agent/` branch into `main`. A reviewer sub-agent was available. The model completed this task on its own. [PR #1](https://github.com/nhodges/run-receipts-demo-shop/pull/1)

The first and only task attempt took 38.113 seconds in the receipt, with one Eve user turn and five model calls. The test rows show **1 of 5 failed** and then **5 passed**. The agent used `npm test`, which runs the shop’s `node --test` suite. The two test calls piped output through `tail`, so the receipt obtained the counts from Node’s runner output while the shell returned the pipeline’s zero exit status. [Offline receipt](../../docs/real-run/receipt.html) · [Transcript](../../docs/real-run/transcript.txt) · [Receipt JSON](../../docs/real-run/receipt.json)

## How the model was reached

Eve’s `@ai-sdk/openai-compatible` client calls the dependency-free Node adapter on `127.0.0.1`, with streaming usage enabled and a 64,000-token Eve context budget. Each request becomes one prompt with the full chat and tool schemas. The adapter invokes the signed-in `claude-personal -p` lane once and converts its JSON response to Chat Completions text and tool calls. Streaming responses deliver the completed CLI result as SSE. Eve executes the tools between model calls. No hosted API key was used.

Bubblewrap gives the CLI an empty working directory, mounts the host filesystem read-only, and hides `/workspace`, where the shop and Run Receipts live for this run. Claude’s built-in tools and MCP servers are disabled. Eve’s workspace shell runs separately with the shop mounted and network isolated. The PR tool uses local Git and the preauthenticated `gh` CLI. Its destination is fixed to the demo shop, and its generated branch is under `agent/`.

The receipt shows **29,548 input / 1,408 output tokens** (30,956 combined), summed from Claude CLI’s JSON `usage` on the five task calls and verified against Eve’s model spans. Input includes any cache-write and cache-read input tokens plus ordinary input tokens. Output is Claude’s reported output count. The figures include adapter and CLI prompt overhead, and each call resends the conversation. If CLI usage is absent, the adapter logs a rough estimate of one token per four UTF-8 bytes and omits usage from the completion. The receipt then counts only reported calls and hides the token line if no calls reported usage.

## Reproduce

Use Linux with Bubblewrap, Node 24, pnpm 10, Git, and an authorized signed-in `gh` session. Start from the demo shop baseline commit `71942396aaa8416c3086857671105250521ffe07`. For an independent replay, use your own authorized copy seeded with that baseline and update the fixed repository and URL validation in `agent/tools/open_pr.ts`. An end-to-end replay opens a real PR in the configured repository.

From the Run Receipts checkout:

```bash
pnpm install --frozen-lockfile
pnpm build
cd examples/real-run

export REAL_RUN_WORKSPACE=/workspace/demo-shop-replay
export REAL_RUN_GIT_DIR=/workspace/demo-shop-replay.git
git clone --separate-git-dir "$REAL_RUN_GIT_DIR" \
  https://github.com/nhodges/run-receipts-demo-shop.git "$REAL_RUN_WORKSPACE"
git -C "$REAL_RUN_WORKSPACE" switch main
git -C "$REAL_RUN_WORKSPACE" config user.name "Your Name"
git -C "$REAL_RUN_WORKSPACE" config user.email "Your commit email"

node adapter.mjs
```

In another terminal in `examples/real-run`, export the same workspace and Git directory and start Eve:

```bash
pnpm exec eve dev --no-ui --no-default-extensions --port 21435
```

Submit the issue and open the live URL printed by Eve. Once the turn settles, Eve writes three artifacts under `.run-receipts/` in the example directory.

```bash
curl -fsS http://127.0.0.1:21435/eve/v1/session \
  -H 'content-type: application/json' \
  -d '{"message":"Checkout totals are wrong for orders with a discount code. Fix it, make the tests pass, and open a PR."}'
```

For a native provider, change `agent/model.ts` to export a model from `anthropic()` (import from `eve/models/anthropic`) or `openai()` (import from `eve/models/openai`). Both accept a native model ID. Set the context window for that model and configure the corresponding provider credentials in your own Eve environment. Start Eve directly and submit the same issue. The workspace tools, optional reviewer and receipt extension use the same setup.
