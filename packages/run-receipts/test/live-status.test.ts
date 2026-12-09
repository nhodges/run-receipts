import { test } from "node:test";
import assert from "node:assert/strict";
import { connectionView, headerStatus, isInstant, isRefusal, isSettling, printerFailure, refusalText, RETRY_BUDGET, revealStep, SETTLE_MS, STAGGER_MS } from "../extension/lib/live-status.ts";

import { foldReceipt } from "../extension/lib/fold.ts";
import { loadDir } from "./helpers.ts";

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

test("the printer shows the current state as rows arrive, settle and finish", () => {
  assert.equal(headerStatus({ done: false, running: false }).text, "Live");
  assert.equal(headerStatus({ done: false, running: true }).text, "Printing");
  assert.equal(headerStatus({ done: false, running: false }).text, "Live");
  assert.deepEqual(headerStatus({ done: true, running: true }), { text: "Done", printing: false });
  assert.equal(isInstant("note"), true);
  assert.equal(isInstant("merge"), true);
  assert.equal(isInstant("open"), true);
  assert.equal(isInstant("edit"), false);
});

test("a line settles in the same instant its print period ends", () => {
  for (const ms of [0, 1, 219, 220, 490, 650, 699, 700, 701, 820, 5000]) {
    const printing = headerStatus({ done: false, running: false, msSinceAppend: ms }).printing;
    assert.equal(isSettling(ms), printing, `${ms} ms after the row appeared`);
  }
});

test("rows of one snapshot are revealed one at a time; the first snapshot is shown whole", () => {
  assert.equal(STAGGER_MS, 220);
  const ids = ["a", "b", "c", "d"];
  assert.deepEqual(revealStep(new Set(), ids, true), { now: ids, later: 0 });
  const shown = new Set(["a"]);
  const beats: string[][] = [];
  for (let step = revealStep(shown, ids, false); step.now.length; step = revealStep(shown, ids, false)) {
    beats.push(step.now);
    assert.equal(step.later, ids.length - shown.size - step.now.length);
    for (const id of step.now) shown.add(id);
  }
  assert.deepEqual(beats, [["b"], ["c"], ["d"]]);
  // a single new row needs no queue; a row inserted mid-list is still found
  assert.deepEqual(revealStep(new Set(["a", "c"]), ["a", "b", "c"], false), { now: ["b"], later: 0 });
  assert.deepEqual(revealStep(new Set(ids), ids, false), { now: [], later: 0 });
});

test("the printer labels old failures after a passing test", () => {
  const { entries } = foldReceipt(loadDir("coding-run"), { final: true });
  const passed = entries.findIndex((e) => e.kind === "test" && e.status === "done");
  assert.equal(printerFailure(entries.slice(0, passed)), "2/9 FAIL");
  assert.equal(printerFailure(entries.slice(0, passed + 1)), "1 prior fail");
});
