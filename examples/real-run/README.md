# Unscripted checkout fix

Eve received one issue asking it to fix incorrect checkout totals for discounted orders, pass the tests, and open a PR. Claude Fable 5.2 edited `src/checkout.js`, turned one failure out of five shop tests into five passes, and opened PR #4. The single hands-off turn ran commit `d3b189b` and took **39.126 seconds**, with **6 model calls** and **36,518 input / 2,107 output tokens**. The runner confirmed the checkout's mode `0600` manifest matched the baseline before submission and then observed the turn through completion without operator intervention. [PR #4](https://github.com/nhodges/run-receipts-demo-shop/pull/4) · [Offline receipt](../../docs/real-run/receipt.html) · [Transcript](../../docs/real-run/transcript.txt) · [Receipt JSON](../../docs/real-run/receipt.json) · [Per-call usage](../../docs/real-run/adapter-usage.jsonl) · [Timeline](../../docs/real-run/timeline.txt) · [Artifact notes](../../docs/real-run/NOTE.txt)

PRs #1 and #2 were closed as superseded. PR #3 came from an operator-assisted run in which the operator moved Eve-created empty directories out of the shop mid-turn. It was open when the latest run began and closed after PR #4 opened. The prior hands-off attempt passed all five shop tests in one turn, taking 107.941 seconds and 11 model calls with 99,535 input and 5,250 output tokens. It opened no PR because the publisher refused the checkout's byte-identical mode `0600` manifest twice. Its artifacts are preserved in Git at `7122a29`. [PR #3](https://github.com/nhodges/run-receipts-demo-shop/pull/3)

## How the model was reached

Eve sends Chat Completions requests to a local Node adapter with a fresh per-run bearer token. Each request becomes one CLI prompt containing the conversation and tool schemas. Eve executes the returned tool calls. The example needs no hosted API key because it routes through the CLI you are signed into. The receipt counts the usage returned to Eve, including cached input, and excludes failed CLI responses that report no usage to Eve.

The CLI runs with a scrubbed environment, an empty working directory, and read-only mounts for its executable, its selected sign-in profile, and system dependencies. It needs network access to reach its provider and must be trusted with that profile. Its built-in tools and MCP servers are disabled.

The root and reviewer disable Eve's optional default tools, including web access. Both explicitly load bash and the three workspace file tools. Only the root can call `open_pr`. Bubblewrap runs bash and the file tools without network access, with a scratch `/tmp`, read-only system runtimes, and the shop mounted at `/run/real-run/shop`. The file tools resolve workspace-relative paths through open directory descriptors and reject symlinks, hardlinks, Git metadata, credential-like dotfiles, and oversized files. Bash can read and modify the disposable workspace and read the mounted system runtimes. Start with a clean clone containing no private files.

The host publisher uses system Git and GitHub CLI with a fixed executable search path, isolated Git config, private staging, and the signed-in GitHub CLI's credential helper. It publishes changes only to `README.md` and non-executable `.js` files under `src/` and `test/`. It compares `package.json` with the baseline by content and rejects executable bits on the other publishable files. It refuses baseline-file deletions and reports disallowed entries, including ignored files, dotfiles, workflow paths, scripts, and non-regular files. Staging refusals allow a corrected retry before the push. This path policy does not inspect the contents of allowed files or the PR body. Treat the resulting PR and its code as untrusted. The local Eve HTTP endpoint trusts localhost callers, so any local process that can reach it can start a turn that opens a PR; run it only on a trusted host.

## Reproduce

Use Linux with working unprivileged Bubblewrap namespaces, Node 24, npm, pnpm 10, and Git and an authorized, signed-in GitHub CLI installed in `/usr/bin` or `/usr/local/bin`. The shop and its planted bug were written for the demo. The model chooses its own actions.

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

The workspace sandbox mounts the Node executable that runs Eve and the npm package selected by `REAL_RUN_NPM`. With mise or nvm, activate your Node installation before launching Eve. Keep the disposable workspace outside `/usr` and `/tmp`. The separate Git directory keeps clone metadata outside the workspace mount. `REAL_RUN_GIT_DIR` is used to validate this separation. The publisher creates and uses its own Git directory.

Submit the issue from another terminal. Once the turn settles, Eve writes the receipt HTML, JSON and transcript under `.run-receipts/` in the example directory.

```bash
curl -fsS http://127.0.0.1:21435/eve/v1/session \
  -H 'content-type: application/json' \
  -d '{"message":"Checkout totals are wrong for orders with a discount code. Fix it, make the tests pass, and open a PR."}'
```
