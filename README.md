# Run Receipts

[![CI](https://github.com/nhodges/run-receipts/actions/workflows/ci.yml/badge.svg)](https://github.com/nhodges/run-receipts/actions/workflows/ci.yml)

**See what your eve agent is doing, and why a run failed.** Run Receipts is an [eve](https://eve.dev) extension that turns an agent run into an activity log: one row per step, sub-agent lanes that branch off and come back, failures in red with the failing test names. When the run ends you keep an offline record of it.

- **Watch it live.** Rows appear as eve records events, so you can follow the agent and its sub-agents while they work.
- **Debug a failed run.** Failing tests, non-zero exits and cancelled sub-agents are marked where they happened, next to the edit that came before and the fix that came after, and a sub-agent lane that never returned ends in **No return recorded**.
- **Keep a record.** A self-contained HTML receipt and a plain-text transcript, for when you need proof of what ran or a post-mortem later.

![Live view filling in while the agent runs: a scripted coding run with real file edits and real tests](docs/live.gif)

<sub>[Watch the demo (MP4)](docs/demo.mp4). eve's mock model plays scripted decisions; the file edits and `node --test` runs are real; the PR is a stub and the receipt labels it `(stub)`.</sub>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/receipt-dark.png">
  <img src="docs/receipt-light.png" width="480" alt="A coding run printed on receipt tape with bracketed sub-agent lanes, a test failure and the final totals">
</picture>

- **Live view** while the agent works: the log follows new rows unless you've scrolled up; when the receipt first settles as finished, it scrolls to the end even if you had scrolled up.
- **A receipt at the end**: one self-contained HTML file. The page itself makes no network requests, but clicking a PR chip opens the link in your browser. It still opens years later with no server. It has a totals footer: duration, agents, files changed and read, lines changed, failed steps, tokens and models. The file and line totals are labelled **(via file tools)**: they count the agent's file-tool calls, not a diff of the workspace.
- **A plain-text transcript** of the same run, for terminals and CI logs.

It's built from eve's own session stream (stream v27): what eve recorded and what the tools returned, not the agent's own summary of what it did.

## Install and use (3 steps)

You need Node.js 24+, pnpm or npm, and an eve agent project (`npx eve@latest init my-agent` scaffolds one). To try Run Receipts without a project of your own, run the example from a clone as shown in [The example](#the-example).

Run Receipts is not on npm. Each release is a prebuilt tarball attached to a [GitHub Release](https://github.com/nhodges/run-receipts/releases), and you install it from that URL. Adding `run-receipts` by its bare name will not install this project.

```bash
# 1. add the release tarball, from the root of your eve agent project
pnpm add https://github.com/nhodges/run-receipts/releases/latest/download/run-receipts.tgz
# or: npm install https://github.com/nhodges/run-receipts/releases/latest/download/run-receipts.tgz
```

```ts
// 2. mount it: agent/extensions/receipts.ts
import receipts from "run-receipts";
export default receipts({ timeZone: "Europe/Amsterdam" });
```

```bash
# 3. run your agent as usual
pnpm exec eve dev
#   [run-receipts] live view: http://127.0.0.1:2000/eve/v1/receipts/<sessionId>
#   [run-receipts] 15 events → <sessionId>.html in /path/to/your-agent/.run-receipts
```

Open the live URL while the agent works. When a root session’s turn settles, the hook writes or updates `<sessionId>.html` (the receipt), `<sessionId>.txt` (the transcript) and `<sessionId>.json` (the folded data) in `.run-receipts/` by default. Each file covers the session so far.

**No extension?** The same tarball ships a `run-receipts` CLI that works against any running eve app, and against recorded streams, so you can install it in any project and leave the agent unmounted. Add `--agent Atlas` to `fetch` or `render` to match the example's main agent name.

```bash
pnpm exec run-receipts watch http://127.0.0.1:2000 <sessionId>   # live view of that run on 127.0.0.1:4747, nothing mounted in the agent
pnpm exec run-receipts fetch http://127.0.0.1:2000 <sessionId>   # receipt + transcript + JSON (add --raw for the unredacted streams)
pnpm exec run-receipts render session_*.ndjson -o receipt.html   # from saved NDJSON streams
```

With npm, use `npx --no-install run-receipts` in place of `pnpm exec run-receipts`.

## How it hooks into eve

| Piece | eve surface | What it does |
| --- | --- | --- |
| `extension/hooks/receipt.ts` | [hook](https://eve.dev/docs/guides/hooks) on `turn.settled` | Reads the session with `sessions.attach(id).stream({ follow: false })`, then reads the sub-agent sessions it finds through `child.opened`, up to 64 sessions including the root. It folds them into one receipt and writes the files. It never fails the run. |
| `extension/channels/receipts.ts` | [custom channel](https://eve.dev/docs/channels/custom) routes | `GET /eve/v1/receipts/:id` serves the live view. `/:id/live` follows the session and the sub-agent sessions it opens on the server, folds them (up to 64 sessions including the root) and sends each changed receipt as one NDJSON line (redacted, no raw tool output). `/:id/receipt.html`, `/:id/transcript.txt` and `/:id/receipt.json` serve snapshots of the session so far, including during an active turn. Every route serves root sessions only. |
| `extension/tools/note.ts`, `phase.ts` | tools (`receipts__note`, `receipts__phase`) | The agent can leave a quoted note for reviewers (`@mentions` are highlighted) or name the phase it's starting. |
| `extension/lib/fold.ts` | `eve/events` stream facts | A pure, deterministic fold from events to entries. The live feed, the hook and the CLI all use it; the browser only renders what it is sent. |

### From events to rows

- **One row per call, with exceptions noted below.** `call.requested` opens the line item. The live printer shows the current work as new lines arrive. `call.settled` updates that row in place. eve's hidden calls and task controls are skipped.
- **Sub-agents.** Agent calls made in the same model step share one hand-off row, and their lanes fork out of it. Each lane holds the rows from that sub-agent's own session. Each bracket closes on the row where the parent recorded that sub-agent's return: **got the result from** for a successful return, or **got no result from** for a failed, denied or cancelled one. Successful results from the same hand-off that are next to each other in time order share a row, unless a phase marker (dropped before rendering) sits between them (**got the results from**). Returns with another row between them, and failed or cancelled returns, get their own row. A lane with no recorded result stays open and ends in **No return recorded**.
- **Failures and warnings.** Failed calls and failing test runs are red. Test badges come from the runner's own summary (`2 of 9 failed`, from node:test, Jest, Vitest or pytest output); a test command that exits non-zero without a parsed failure count gets a red `exit N` badge instead. When eve reports that the test tool call itself failed, the underlying badge text is *failed*, but the receipt and live view show the row's result as **FAIL**; a denied or cancelled test call gets a warning badge with that outcome, in the normal text color. A non-zero exit from a command that isn't a test run, or a denied or cancelled call, is a warning, shown in the normal text color (only failures are red).
- **Diff counts only when they're attributable.** `edit_file` has its own before and after text. A new file counts its lines. A rewrite gets counts only if the receipt saw the full previous content from an untruncated `read_file` or an earlier write in the same session. Shell commands never get counts, and because a command may have changed any file, the receipt forgets that session's earlier file contents after one. A failed, denied or cancelled `write_file` or `edit_file` makes the receipt forget only that file's earlier contents. It can't see writes made by another sub-agent in a shared workspace, so a rewrite's count assumes nobody else touched the file. A diff too large to compute exactly shows no count rather than a guess.
- **Totals.** Sub-agent usage counts once in token and cost totals, using the parent’s rollup only when the receipt read no facts from that child session. *Files changed* counts files the agent wrote or edited with file tools (`write_file`, `edit_file`), and only edits that went through. It is not a workspace diff: a file changed by a shell command can't be attributed and isn't counted. The receipt footer and the live view's finished footer label the count *Files changed (via file tools)* and the line total *Lines (via file tools)*, and the transcript ends its `Changed` and `Lines` rows with the same words; *files only read* are listed separately; a read counts as soon as it is requested, so a failed or denied read can appear there. *Failed steps* counts every row that failed during the run, including a test run that a later fix turned green; the summary line shows the badge of the most recent test run that has one, which can be a parsed test count (`2 of 9 failed`, `9 passed`), an exit-code badge (`exit 2`) when a test command exits non-zero without a parsed failure count, *failed* when eve reports that the test tool call itself failed, or the plain text `denied` or `cancelled` for a denied or cancelled test call.
- **PRs.** A PR link is usually found when a tool result includes a GitHub pull-request URL, but this isn't guaranteed (see [Limitations](#limitations)). When the row's action is the generic *used*, it changes to *opened* only for a tool whose name says it opens or creates PRs (`open_pr`, `create_pull_request`, …), or to *linked* for any other tool (`get_pr`, `list_prs`, …). A shell command keeps its own action (*ran*, or *ran the tests*) and still gets the PR link. A non-shell tool can return `stub: true` to mark a stand-in, and the link then reads `PR #218 (stub)`. A PR link found in shell output is never marked as a stub.
- **Phases.** Plan, then Build, then Test, inferred from what the agent does: reads, then writes and hand-offs, then test commands. Inferred phases never step back, so a fix after a failing test stays under Test. Once the agent calls `receipts__phase` (the example names its phases this way), inference stops and phases change only when it calls the tool again (an explicit call can move back, for example from Test to Build).
- **Failure details.** Open the separate **[+] failure details** disclosure to see available details such as redacted failing test names (`✖ …`, `not ok …`). The transcript prints these details under the row.
- **Notes.** Narration such as "Looking for float math first." usually appears on the next row, as a short aside under it in the receipt, transcript and live view, with exceptions (see [Limitations](#limitations)). Notes left with `receipts__note` and the final reply (a *wrapped up* row) show everywhere.
- **Agents and times.** Boxed agent codes match their lane’s stroke pattern. Each activity row of the receipt and live view starts with a 24-hour timestamp, and each activity row of the transcript starts with a 12-hour timestamp (phase headings carry none); results such as line changes or test counts sit on the right.
- **Live header.** The printer bar reads **PRINTING** while a step is active or a new row is settling, and **LIVE** between steps. When the run finishes, the receipt shows its outcome, such as **COMPLETED**. New rows that arrive together appear one at a time, except that the first snapshot and, when the browser asks for reduced motion, every update appear at once.
- **Order.** Rows are sorted by time, with fork → lane rows → merge as hard constraints, so receipts are stable even when sub-agent streams are read late. Replayed stream lines are deduplicated: typed records by their eve position, raw wire lines by content. After a dropped stream the live view tries to reconnect, up to a retry limit, without duplicating rows; after a clean close on a settled receipt it doesn't reconnect.

## Sharing and access (read before you post a receipt)

- The receipt makes no network requests: its `Content-Security-Policy` starts from `default-src 'none'` and only allows the page's own inline CSS and script (for Replay and the theme toggle) plus `data:` images. It has no fonts, images or scripts from anywhere. Chips that link to a PR open in a new tab with `noopener noreferrer`, and only `http(s)` links are kept.
- All text is escaped, including the JSON embedded in the page.
- Things that look like credentials are redacted before anything is rendered, and before commands, tool errors and sub-agent excerpts are shortened (a generic tool name is shortened to 40 characters first and redacted after, so a credential in a tool name can lose the part that would have matched a redaction rule): provider key formats, bearer and Basic auth, cookie headers, `curl -u user:pass`, `user:pass@` and token-only userinfo in URLs, signed-URL and token query parameters, quoted JSON keys (`"api_key": …`), assignments and flags with secret-sounding names (`AWS_SECRET_ACCESS_KEY=…`, `--token …`) and private keys. That covers commands, quotes, file names, phase labels, agent and model names. Links keep only scheme, host and path. Receipts can include shortened, redacted tool error messages and sub-agent result excerpts, as well as redacted failing test names. Commands are shortened. Redaction is pattern-based and can miss an opaque value with no label, so read a receipt before you post it.
- The live view gets the same redacted receipt: the server folds the root session identified in the URL along with its sub-agent sessions and sends only the result. Sub-agent sessions appear inside their root receipt, and direct requests for a sub-agent session return 404.
- The CLI's `fetch --raw` writes the unredacted `.ndjson` session streams. Treat those as raw session data and don't share them. Without `--raw` it writes only the receipt, transcript and JSON.
- Routes default to `access: "local"`: they answer only requests whose URL host is a loopback host (`localhost`, any `127.x.x.x`, `::1`), and never when `NODE_ENV`/`VERCEL_ENV` is production. **This checks the host in the request URL (`new URL(request.url).host`), not who is connecting.** If the app listens on `0.0.0.0` (containers, staging hosts) or sits behind a proxy that passes `Host: localhost` through into the request URL, anyone who can reach it may be able to get in this way. Use `"token"` there.
- `access: "token"` with a `token`: open the live view as `/eve/v1/receipts/<id>?token=…`; the page passes the token on to its live feed and download links. The configured token grants access to any root receipt whose session ID the caller knows. A token in a URL can end up in browser history, proxy logs and screenshots, so use a long random value just for this and rotate it. API clients can send `Authorization: Bearer …` instead, but the live page itself needs the `?token=` form, because the browser doesn't repeat that header on the page's own requests.
- `"public"` exists for demos on throwaway data.

## Options

**Example configuration**

```ts
receipts({
  dir: ".run-receipts",   // default output directory for settled turns
  access: "local",        // default route access ("local" | "token" | "public")
  token: process.env.RECEIPTS_TOKEN, // example token source for token mode
  timeZone: "UTC",        // example row time zone
  agentName: "Atlas",     // example display name for the main agent
  narration: true,       // default to showing narration as quoted notes
  // timeScale: 60,       // example elapsed-time multiplier for demos
});
```

Set `dir: false` to skip writing files to disk. Receipt routes remain available.

`agentName` defaults to the name recorded by eve. For rendered timestamps, `timeZone` defaults to the server’s zone for files and the viewer’s zone in the live view. `timeScale` is an optional positive factor and is unset by default.

## The example

[`examples/coding-agent`](examples/coding-agent) is an eve coding agent wired with Run Receipts. Its model is eve's deterministic `mockModel`, which plays a scripted sequence of decisions, so no API key is needed. The tools are real. It greps and reads a small invoicing repo, hands an audit to a `reviewer` sub-agent and the docs to a `docs` sub-agent, writes and edits files, and runs the repo's real `node --test` suite, which fails 2 of 9 and then passes after a second edit. The one stub is `open_pr`, which returns a fictional PR URL with `stub: true`, so the receipt shows `PR #218 (stub)`.

The demo’s `--pace` sets a base beat of 1400 ms by default. Scripted steps can wait fractions or multiples of a beat. The `timeScale` option, set through `DEMO_TIME_SCALE`, stretches the receipt’s clock so one beat reads as one minute. Use `--pace 0` to skip scripted waits and keep wall-clock timestamps.

```bash
git clone https://github.com/nhodges/run-receipts && cd run-receipts
pnpm install && pnpm build
pnpm demo                         # one run; prints the transcript and writes the receipt
node examples/coding-agent/scripts/demo.mjs --keep              # keeps eve dev running so you can open the live view
node examples/coding-agent/scripts/demo.mjs --pace 0            # as fast as it goes, real timestamps
```

### A real run

Claude Fable 5.2 fixed the demo shop’s checkout bug and opened PR #4 in one hands-off Eve turn on commit `d3b189b`. The shop went from one failing test to five passes. The turn took **39.126 seconds** and used **6 model calls**, with **36,518 input and 2,107 output tokens**. The runner submitted one issue and observed the receipt through turn end without operator intervention. [PR #4](https://github.com/nhodges/run-receipts-demo-shop/pull/4) · [Offline receipt](docs/real-run/receipt.html) · [Transcript](docs/real-run/transcript.txt) · [Timeline](docs/real-run/timeline.txt) · [Per-call usage](docs/real-run/adapter-usage.jsonl) · [Example and reproduction steps](examples/real-run)

PRs #1 and #2 were closed as superseded. PR #3 came from an operator-assisted run in which the operator moved empty directories out of the shop mid-turn. It was open when the latest run began and closed after PR #4 opened. The first hands-off attempt passed all five shop tests but opened no PR because the publisher rejected a byte-identical `package.json` at mode `0600`. Its artifacts are preserved in Git at `7122a29`. [PR #3](https://github.com/nhodges/run-receipts-demo-shop/pull/3)

## Develop

Clone and build with pnpm 10. This is also how you run the example.

```bash
git clone https://github.com/nhodges/run-receipts && cd run-receipts
pnpm install
pnpm build        # live bundle → eve extension build → core + CLI
pnpm test         # golden tests over a recorded eve run, plus fold, render and access tests
```

On a clean checkout, `pnpm install` may warn “Failed to create bin ... dist/cli.mjs”. The warning is harmless because `pnpm build` creates the CLI.

Releases are cut by pushing a `v*` tag: [`release.yml`](.github/workflows/release.yml) runs the CI checks, packs `packages/run-receipts` with `npm pack` and attaches `run-receipts-<version>.tgz` to a GitHub Release. Nothing is published to npm.

The golden fixtures in `packages/run-receipts/test/fixtures/` are real eve 1.10.0 streams recorded with `run-receipts fetch`: `coding-run` has a parent session and two sub-agent sessions from the example, and `probe` is a separate run with one sub-agent session from a different eve agent.

## Limitations

- **PR links.** A PR link is only added for a successful call, and only when the URL is in the text the receipt reads. For a result object, that text is its string `text` field, or its string `message` field if there is no string `text`; any other object is searched as its JSON. Arrays are read element by element the same way as objects, so a PR URL in another field of an element that has a `text` field can be missed. For a shell command it is stdout and stderr. File reads and writes handled by the file branches, and sub-agent returns, aren't checked. Only `https://github.com/.../pull/N` URLs match.
- **Narration.** Narration goes on the next call or hand-off row in its lane, in the same model run. It is lost if that row is a dropped `receipts__phase` call or belongs to a different run, a later narration can replace it, and a `receipts__note` result can replace the aside. Narration left at the end of a lane becomes a standalone note.
- **Exit-N test label.** A test command that exits non-zero without a parsed failure count gets an `exit N` badge. The receipt and live view show it as `exit N · FAIL`; the transcript and summary show `exit N`.
- **Sub-agent returns.** Whether two successful returns share a **got the results from** row depends on lane ordering, not timestamps alone: they must be next to each other after the fork and lane ordering is applied, come from the same hand-off, and have no phase marker between them.
- **Printer bar.** Pending approvals and questions don't count as running, but a newly appearing approval or question row can show **PRINTING** for about 700 ms while animations settle.
- **CLI and live feed.** CLI `fetch` and `watch` read eve's session-stream endpoint (`/eve/v1/session/:id/stream`), so that endpoint has to be reachable. Each line of the live feed (`/:id/live`) wraps the receipt as `{ receipt, ended }`, and a change to `ended` alone can send another line with the same receipt.

## Credits

Thanks to [@flohoeller](https://x.com/flohoeller) for Agent Activity Log for Affect UI, which inspired us to show an agent run as a readable activity log with sub-agent lanes. Run Receipts is an independent, open-source, eve-native project with its own visual design. It reads eve’s session stream and gives you a zero-network, single-file receipt with failure details and totals, plus a plain-text transcript you can keep after the run.
