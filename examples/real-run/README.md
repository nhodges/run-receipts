# Unscripted checkout fix

Eve received one issue: “Checkout totals are wrong for orders with a discount code. Fix it, make the tests pass, and open a PR.” Claude Fable 5.2 read the shop code and tests, edited `src/checkout.js`, ran the suite, and invoked `open_pr`. [PR #2](https://github.com/nhodges/run-receipts-demo-shop/pull/2)

The hardened replay had one Eve user turn, six model calls, and 34.106 seconds elapsed. The six Eve model spans sum to **35,750 input / 2,022 output tokens**. The receipt shows **5 passed**. A separate check of the pinned baseline found **1 of 5 failed**. [Offline receipt](../../docs/real-run/receipt.html) · [Transcript](../../docs/real-run/transcript.txt) · [Receipt JSON](../../docs/real-run/receipt.json)

## How the model was reached

Eve sends Chat Completions requests to a local Node adapter with a fresh per-run bearer token. Each request becomes one CLI prompt containing the conversation and tool schemas. Eve executes the returned tool calls. The example needs no hosted API key because it routes through the CLI you are signed into. The receipt counts the usage returned to Eve, including cached input, and excludes failed CLI responses that report no usage to Eve.

The CLI runs with a scrubbed environment, an empty working directory, and read-only mounts for its executable, its selected sign-in profile, and system dependencies. It needs network access to reach its provider and must be trusted with that profile. Its built-in tools and MCP servers are disabled. The workspace shell and the three file tools run separately under Bubblewrap without network access. The file tools accept workspace-relative paths and refuse symlinks, Git metadata, credential-like dotfiles, and oversized files. Shell commands can read system runtime files and modify the disposable workspace. Start with a clean clone that contains no private files. The publisher runs on the host using your signed-in GitHub CLI, copies eligible regular workspace files into a private staging tree, and pushes to the fixed demo repository. Treat model-generated code and the resulting PR as untrusted.

## Reproduce

Use Linux with working unprivileged Bubblewrap namespaces, Node 24, npm, pnpm 10, Git, and an authorized signed-in GitHub CLI. The shop and its planted bug were written for the demo. The model chooses its own actions.

`claude-personal` is this machine's signed-in wrapper. To use an equivalent CLI, set `REAL_RUN_CLI` to its absolute executable path and `REAL_RUN_CLI_RUNTIME` to the absolute executable the wrapper invokes as `claude`. For a standalone binary, use its path for both variables. Set `REAL_RUN_CLI_PROFILE` to the name of its signed-in profile directory under your home directory (default `.claude-personal`). Sign in before starting the adapter. It expects Claude Code-compatible print mode and JSON output, including usage and disabled tools, strict MCP config, restricted and safe mode, and no session persistence. The profile is mounted read-only.

Use an authorized shop repository seeded with the baseline below. For an independent copy, update the fixed repository and pull request URL validation in `agent/tools/open_pr.ts`. Submitting the issue opens a real PR in that repository.

From the Run Receipts checkout:

```bash
pnpm install --frozen-lockfile
pnpm build
cd examples/real-run

export REAL_RUN_WORKSPACE=/workspace/real-run/shop
export REAL_RUN_GIT_DIR=/workspace/real-run/shop.git
mkdir -p "$(dirname "$REAL_RUN_WORKSPACE")"
git clone --separate-git-dir "$REAL_RUN_GIT_DIR" \
  https://github.com/nhodges/run-receipts-demo-shop.git "$REAL_RUN_WORKSPACE"
git -C "$REAL_RUN_WORKSPACE" switch --detach 71942396aaa8416c3086857671105250521ffe07

# Use the real npm-cli.js path if your version manager exposes an npm shim.
export REAL_RUN_NPM="$(realpath "$(command -v npm)")"
export REAL_RUN_MODEL_TOKEN="$(node -p 'require("node:crypto").randomBytes(32).toString("hex")')"
node adapter.mjs &
adapter_pid=$!
trap 'kill "$adapter_pid" 2>/dev/null || true' EXIT
pnpm exec eve dev --no-ui --no-default-extensions --port 21435
```

The workspace sandbox mounts the Node executable that runs Eve and the npm package selected by `REAL_RUN_NPM`. With mise or nvm, activate your Node installation before launching Eve. The trusted workspace and its separate Git directory must be outside `/usr` and `/tmp`.

Submit the issue from another terminal. Once the turn settles, Eve writes the receipt HTML, JSON and transcript under `.run-receipts/` in the example directory.

```bash
curl -fsS http://127.0.0.1:21435/eve/v1/session \
  -H 'content-type: application/json' \
  -d '{"message":"Checkout totals are wrong for orders with a discount code. Fix it, make the tests pass, and open a PR."}'
```
