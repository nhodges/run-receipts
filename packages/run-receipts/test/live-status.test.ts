import { test } from "node:test";
import assert from "node:assert/strict";
import { connectionView, isRefusal, refusalText, RETRY_BUDGET } from "../extension/lib/live-status.ts";

test("a refusal (bad or missing session) stops at once with the server's message", () => {
  assert.equal(isRefusal(404), true);
  assert.equal(isRefusal(403), true);
  assert.equal(isRefusal(429), false);
  assert.equal(isRefusal(502), false);
  const v = connectionView({ attempt: 0, hasRows: false, refusal: refusalText(404, "Session not found. Check the session id in the live view URL.") });
  assert.equal(v.tone, "bad");
  assert.equal(v.retryInMs, undefined);
  assert.match(v.text, /HTTP 404\): Session not found/);
});

test("a dropped connection warns visibly even when rows are already on screen, then gives up", () => {
  assert.equal(connectionView({ attempt: 1, hasRows: true }).text, "", "quiet at first");
  const mid = connectionView({ attempt: 3, hasRows: true });
  assert.equal(mid.tone, "warn");
  assert.match(mid.text, /Connection lost/);
  assert.ok(mid.retryInMs! > 0);
  const empty = connectionView({ attempt: 3, hasRows: false });
  assert.match(empty.text, /reach the run/);
  const dead = connectionView({ attempt: RETRY_BUDGET, hasRows: true });
  assert.equal(dead.tone, "bad");
  assert.equal(dead.retryInMs, undefined);
  assert.match(dead.text, /Reload/);
});

test("retry delay backs off and is capped", () => {
  const d = [0, 1, 2, 5, 10].map((attempt) => connectionView({ attempt, hasRows: true }).retryInMs);
  assert.deepEqual(d, [500, 1000, 2000, 8000, 8000]);
});
