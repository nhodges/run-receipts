import { test } from "node:test";
import assert from "node:assert/strict";
import { redact, safeLink } from "../extension/lib/redact.ts";
import { foldReceipt } from "../extension/lib/fold.ts";
import { renderReceiptHtml } from "../extension/lib/html.ts";
import { renderTranscript } from "../extension/lib/text.ts";
import { stream } from "./helpers.ts";

// Fake values, assembled at runtime so no credential-shaped literal sits in the source.
const fake = (...parts: string[]) => parts.join("");
const VALUE = fake("hunter", "2-not-a-real-value");

test("credentials in URLs, auth headers, JSON and env assignments are redacted", () => {
  const cases: Array<[string, string]> = [
    [`git clone https://bob:${VALUE}@github.com/acme/shop`, "https://[redacted]@github.com/acme/shop"],
    [`curl -H 'Authorization: Basic ${fake("YWxhZGRp", "bjpvcGVuc2VzYW1l")}' x`, "Authorization: Basic [redacted]"],
    [`curl -H "Authorization: Bearer ${fake("abc123", "def456ghi789")}"`, "Bearer [redacted]"],
    [`{"api_key": "${VALUE}", "name": "shop"}`, `{"api_key": [redacted], "name": "shop"}`],
    [`{'client_secret': '${VALUE}'}`, `{'client_secret': [redacted]}`],
    [`AWS_SECRET_ACCESS_KEY=${VALUE} make deploy`, "AWS_SECRET_ACCESS_KEY=[redacted] make deploy"],
    [`DB_PASSWORD="${VALUE} with spaces" ./run`, "DB_PASSWORD=[redacted] ./run"],
    [`deploy --token ${VALUE} --verbose`, "deploy --token [redacted] --verbose"],
    [`https://bucket.example/f?X-Amz-Signature=${VALUE}&part=1`, "?X-Amz-Signature=[redacted]&part=1"],
    [fake("sk", "_live_", "a1B2c3D4e5F6g7H8"), "[redacted]"],
    [`git clone https://${VALUE}xyz@github.com/acme/shop`, "https://[redacted]@github.com/acme/shop"],
    [`curl -H 'Cookie: sid=${VALUE}' https://x.test`, "Cookie: [redacted]"],
    [`curl -u bob:${VALUE} https://x.test`, "-u [redacted] https://x.test"],
    [`curl -H 'Authorization: Token ${VALUE}' https://x.test`, "Authorization: Token [redacted]"],
    [`curl -H "Authorization: ApiKey ${VALUE}" x`, "Authorization: ApiKey [redacted]"],
    [`curl -H 'Authorization: ${VALUE}0000' x`, "Authorization: [redacted]"],
    [`curl -b 'sid=${VALUE}; theme=dark' https://x.test`, "-b [redacted] https://x.test"],
    [`curl --cookie "sid=${VALUE}" https://x.test`, "--cookie [redacted] https://x.test"],
    [`curl --cookie=sid=${VALUE} https://x.test`, "--cookie=[redacted]"],
    [`COOKIE=${VALUE} ./run`, "COOKIE=[redacted] ./run"],
    [`curl --user=bob:${VALUE} https://x.test`, "--user=[redacted]"],
    [fake("-----BEGIN RSA PRIVATE", " KEY-----\nMIIabc"), "[redacted]"],
  ];
  for (const [input, want] of cases) {
    const out = redact(input);
    assert.ok(out.includes(want), `${JSON.stringify(input)} → ${JSON.stringify(out)}`);
    assert.ok(!out.includes(VALUE), `value survived in ${JSON.stringify(out)}`);
  }
});

test("ordinary text is left alone", () => {
  const text = "max_tokens=500 · tokens: 15680 · author: Dana · keyboard: us · 9 passed · sort -u names.txt · tar -b 20 -f a.tar · Authorization: Bearer [redacted] · cookie banner shown · ssh://git@github.com/acme/shop";
  assert.equal(redact(text), text);
});

test("links keep only scheme, host and path", () => {
  assert.equal(safeLink(`https://u:${VALUE}@example.com/a/b?token=${VALUE}#frag`), "https://example.com/a/b");
  assert.equal(safeLink("javascript:alert(1)"), undefined);
  assert.equal(safeLink("not a url"), undefined);
});

test("redaction runs before shortening, and covers agent names, models and links", () => {
  const longMessage = `${"x".repeat(190)} token=${VALUE}`;
  const r = foldReceipt([
    stream("s_root", [
      ["session.started", { runtime: { agentName: `ops password=${VALUE}` } }],
      ["delivery.consumed", { parts: [{ kind: "text", text: "Fix it" }] }],
      ["model.started", { modelId: `custom/model?key=${VALUE}` }],
      ["call.requested", { callId: "a", capability: { kind: "agent", name: "helper" }, input: { message: longMessage }, owner: { runId: "r1" } }],
      ["call.settled", { callId: "a", outcome: "completed", output: "ok" }],
      ["call.requested", { callId: "f", capability: { kind: "tool", name: "web_fetch" }, input: { url: `https://bob:${VALUE}@docs.example.com/page?sig=${VALUE}` }, owner: { runId: "r2" } }],
      ["call.settled", { callId: "f", outcome: "completed", output: {} }],
      ["turn.settled", { turnId: "t", outcome: "completed" }],
    ]),
  ], { final: true });
  const json = JSON.stringify(r);
  const html = renderReceiptHtml(r, { timeZone: "UTC" });
  const txt = renderTranscript(r, { timeZone: "UTC" });
  for (const out of [json, html, txt]) assert.ok(!out.includes(VALUE), "a secret survived");
  const link = r.entries.find((e) => e.chips[0]?.kind === "link")!.chips[0]!;
  assert.equal(link.href, "https://docs.example.com/page");
  // the cut-off agent message still lost its secret (redacted first, shortened second)
  assert.ok(!r.entries.find((e) => e.kind === "fork")!.chips[0]!.title!.includes(VALUE.slice(0, 6)));
});

test("transcripts drop terminal control characters", () => {
  const r = foldReceipt([stream("s_root", [
    ["delivery.consumed", { parts: [{ kind: "text", text: "Fix \u001b[31mred\u001b[0m" }] }],
    ["turn.settled", { turnId: "t", outcome: "completed" }],
  ])], { final: true });
  assert.ok(!renderTranscript(r).includes("\u001b"));
});

test("Digest authorization and a quoted JSON Cookie header are redacted whole", () => {
  const digest = `Authorization: Digest username="bob", realm="x", nonce="${fake("n0nce", "value123")}", response="${fake("resp", "onse456")}"`;
  const out = redact(digest);
  assert.match(out, /Authorization: Digest \[redacted\]/);
  assert.doesNotMatch(out, /n0nce|resp0nse|response=/);
  const json = redact(`{"Cookie": "sid=${VALUE}; theme=dark", "Accept": "*/*"}`);
  assert.equal(json, `{"Cookie": [redacted], "Accept": "*/*"}`);
});

test("uppercase *_KEY / *_AUTH assignments and X-Auth style headers are redacted", () => {
  assert.equal(redact(`ENCRYPTION_KEY=${fake("00ff", "aa11bb22cc33")} node app.js`), "ENCRYPTION_KEY=[redacted] node app.js");
  assert.equal(redact(`curl -H "X-Api-Key: ${VALUE}" x`).includes("hunter"), false);
  assert.match(redact(`x-auth: ${VALUE}`), /x-auth: \[redacted\]/i);
  assert.equal(redact("monkey=banana; KEYBOARD=us"), "monkey=banana; KEYBOARD=us");
});
