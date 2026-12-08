# Run Receipts

**See what your eve agent actually did.** Run Receipts is an [eve](https://eve.dev) extension that turns an agent run into an activity log: one row per step, sub-agents that branch off and merge back, failures in red, and a shareable receipt when the run is done.

![Live view filling in while the agent runs: a scripted coding run with real file edits and real tests](docs/live.gif)

<sub>[Watch the demo (MP4, 15 s)](docs/demo.mp4): the live view fills in, the theme flips mid-run, the failing tests open, then the totals. eve's mock model plays scripted decisions; the file edits and `node --test` runs are real; the PR is a stub.</sub>

<picture>
  <source media="(prefers-color-scheme: dark)" srcset="docs/receipt-dark.png">
  <img src="docs/receipt-light.png" width="480" alt="A Run Receipt for a coding run: Plan, Build and Test phases, two sub-agent lanes that fork and merge, a failing test run and the fix">
</picture>

- **Live view** while the agent works: rows appear as eve records events, and the log follows new rows unless you've scrolled up.
- **A receipt at the end**: one self-contained HTML file that loads nothing from the network (its CSP blocks every request). You can attach it to a PR, a ticket or Slack. It also has a totals footer: duration, agents, files, lines changed, failures, tokens and model.
- **A plain-text transcript** of the same run, for terminals, CI logs and PR comments.

It's built from eve's own session stream (stream v27), not from what the agent says it did.

## Install and use (3 steps)

```bash
# 1. add the package to your eve agent (not on npm yet, so build it from this repo)
git clone https://github.com/nhodges/run-receipts && (cd run-receipts && pnpm install && pnpm build)
pnpm add link:./run-receipts/packages/run-receipts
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
#   [run-receipts] 18 events → .run-receipts/<sessionId>.html
```

Open the live URL while the agent works. When each turn ends, `.run-receipts/` holds `<sessionId>.html` (the receipt), `.txt` (the transcript) and `.json` (the folded data).

**No extension?** The CLI works against any running eve app, and against recorded streams:

```bash
node run-receipts/packages/run-receipts/dist/cli.mjs watch http://127.0.0.1:2000 <sessionId>   # live view on :4747, no install in the agent
node run-receipts/packages/run-receipts/dist/cli.mjs fetch http://127.0.0.1:2000 <sessionId>   # receipt + transcript + raw streams
node run-receipts/packages/run-receipts/dist/cli.mjs render session_*.ndjson -o receipt.html   # from saved NDJSON streams
```

## How it hooks into eve

| Piece | eve surface | What it does |
| --- | --- | --- |
| `extension/hooks/receipt.ts` | [hook](https://eve.dev/docs/guides/hooks) on `turn.settled` | Reads the session with `sessions.attach(id).stream({ follow: false })`, then reads each sub-agent session it finds through `child.opened`. It folds them into one receipt and writes the files. It never fails the run. |
| `extension/channels/receipts.ts` | [custom channel](https://eve.dev/docs/channels/custom) routes | `GET /eve/v1/receipts/:id` serves the live view, and `/:id/stream` proxies the session's NDJSON stream (per session, including sub-agents). `/:id/receipt.html`, `/:id/transcript.txt` and `/:id/receipt.json` serve the finished outputs. |
| `extension/tools/note.ts`, `phase.ts` | tools (`receipts__note`, `receipts__phase`) | The agent can leave a quoted note for reviewers (`@mentions` are highlighted) or name the phase it's starting. |
| `extension/lib/fold.ts` | `eve/events` stream facts | A pure, deterministic fold from events to entries. The live page runs the same code in the browser. |

### From events to rows

- **One row per call.** `call.requested` opens the row (shown as *running*, with a pulsing dot). `call.settled` updates that row in place. eve's hidden calls and task controls are skipped.
- **Sub-agents.** Agent calls made in the same model step share one hand-off row, and their lanes fork out of it. Each lane holds the rows from that sub-agent's own session. The lane bends back into the main rail at the row where the parent recorded the result. A lane with no recorded result stays open and ends in **No return recorded**.
- **Failures and warnings.** Failed calls and failing test runs are red. Badges come from the runner's own summary (`2 of 9 failed`, from node:test, Jest, Vitest or pytest output). A non-zero exit from a command that isn't a test run, or a denied or cancelled call, is an amber warning.
- **Diff counts only when they're attributable.** `edit_file` has its own before and after text. A new file counts its lines. A rewrite gets counts only if the receipt saw the full previous content from an untruncated `read_file` or an earlier write. Shell commands never get counts, and because a command may have changed any file, the receipt forgets earlier file contents after one. A diff too large to compute exactly shows no count rather than a guess.
- **Phases.** Plan, then Build, then Test, inferred from what the agent does: reads, then writes and hand-offs, then test commands. Phases never step back, so a fix after a failing test stays under Test. Once the agent calls `receipts__phase` (the example names a "Ship" phase), inference stops and phases change only when it calls the tool again.
- **Failure details.** A failing test row keeps the names of the failing cases (`✖ …`, `not ok …`, redacted) behind a *Failing tests* disclosure, and the transcript prints them under the row.
- **Notes.** Narration such as "Looking for float math first." becomes a quote on the row it leads into. The final reply becomes a *wrapped up* row.
- **Order.** Rows are sorted by time, with fork → lane rows → merge as hard constraints, so receipts are stable even when sub-agent streams are read late. Replayed stream lines are deduplicated: typed records by their eve position, raw wire lines by content. The live view reconnects after a dropped stream without duplicating rows.

## Made to share (review before you do)

- The receipt makes no network requests: its `Content-Security-Policy` starts from `default-src 'none'` and only allows the page's own inline CSS and script (for Replay and the theme toggle) plus `data:` images. It has no fonts, images or scripts from anywhere. Chips that link to a PR open in a new tab with `noopener noreferrer`, and only `http(s)` links are kept.
- All text is escaped, including the JSON embedded in the page.
- Things that look like credentials (API keys, bearer tokens, `password=`, private keys) are redacted before rendering, in commands, quotes, file names and phase labels. Raw tool output is not included, apart from failing test names. Commands are shortened. Redaction is pattern-based, so read a receipt before you post it. The CLI's `.ndjson` exports are raw session data and are not redacted.
- Routes default to `access: "local"`: they answer only requests addressed to a loopback host (`127.0.0.1`, `localhost`, `::1`), and never when `NODE_ENV`/`VERCEL_ENV` is production. For a deployed agent use `access: "token"` with a `token`, and open the live view as `/eve/v1/receipts/<id>?token=…` (the page passes the token on to its stream and download links; API clients can send `Authorization: Bearer …` instead). `"public"` exists for demos.

## Options

```ts
receipts({
  dir: ".run-receipts",   // where end-of-turn receipts go; false to skip files
  access: "local",        // "local" | "token" | "public" for the /eve/v1/receipts routes
  token: process.env.RECEIPTS_TOKEN,
  timeZone: "UTC",        // row times (default: the server's zone for files, the viewer's in the live view)
  agentName: "Atlas",     // display name for the main agent
  narration: true,        // show narration as quoted notes
});
```

## The example

[`examples/coding-agent`](examples/coding-agent) is an eve coding agent wired with Run Receipts. Its model is eve's deterministic `mockModel`, which plays a scripted sequence of decisions, so no API key is needed. The tools are real. It greps and reads a small invoicing repo, hands an audit to a `reviewer` sub-agent and the docs to a `docs` sub-agent, writes and edits files, and runs the repo's real `node --test` suite, which fails 2 of 9 and then passes after a second edit. The one stub is `open_pr`, which returns a fictional PR URL so the PR chip has something to show.

```bash
pnpm install && pnpm build
pnpm demo                         # one run; prints the transcript and writes the receipt
node examples/coding-agent/scripts/demo.mjs --pace 900 --keep   # slower, so you can watch the live view
```

To use a real model, change `model` in `examples/coding-agent/agent/agent.ts` to a provider model id and set that provider's key in `.env.local`.

## Develop

```bash
pnpm install
pnpm build        # live bundle → eve extension build → core + CLI
pnpm test         # golden tests over a recorded eve run, plus fold, render and access tests
```

The golden fixtures in `packages/run-receipts/test/fixtures/` are real eve 1.10.0 streams: a parent session and two sub-agent sessions, recorded from the example with `run-receipts fetch`.

## Credits

The layout (a rail with sub-agent lanes, phase headings, chips) was inspired by Affect UI's Agent Activity Log. Run Receipts is an independent, original implementation: no code or assets from it.

## License

MIT
