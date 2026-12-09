import { test } from "node:test";
import assert from "node:assert/strict";
import { arrivesWorking, connectionView, DOT_MS, headerStatus, isInstant, isRefusal, isSettling, refusalText, RETRY_BUDGET, revealStep, SETTLE_MS, STAGGER_MS, THUMB_IDLE_MS, thumbBox, thumbVisible } from "../extension/lib/live-status.ts";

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

test("the header says Working only while a step is in flight, then shows the visible count", () => {
  // a row just appeared: Working until it settles
  assert.deepEqual(headerStatus({ events: 5, done: false, running: false, msSinceAppend: 0 }), { text: "Working", working: true });
  assert.equal(headerStatus({ events: 5, done: false, running: false, msSinceAppend: SETTLE_MS - 1 }).text, "Working");
  assert.deepEqual(headerStatus({ events: 5, done: false, running: false, msSinceAppend: SETTLE_MS }), { text: "5 events", working: false });
  // a step that is still running keeps it on Working however long it takes
  assert.equal(headerStatus({ events: 6, done: false, running: true, msSinceAppend: 60_000 }).text, "Working");
  // between steps the run is still going, but the header shows what is on screen
  assert.equal(headerStatus({ events: 6, done: false, running: false, msSinceAppend: 5000 }).text, "6 events");
  assert.equal(headerStatus({ events: 1, done: false, running: false, msSinceAppend: 5000 }).text, "1 event");
  // nothing yet, or a finished run
  assert.equal(headerStatus({ events: 0, done: false, running: false }).text, "Working");
  assert.deepEqual(headerStatus({ events: 17, done: true, running: true, msSinceAppend: 0 }), { text: "17 events", working: false });
  // notes and merges are facts the moment they appear: they do not start a Working spell
  assert.equal(isInstant("note"), true);
  assert.equal(isInstant("merge"), true);
  assert.equal(isInstant("edit"), false);
  assert.equal(isInstant("test"), false);
});

test("a row settles in the same instant the header stops saying Working", () => {
  assert.equal(SETTLE_MS, 700);
  assert.ok(DOT_MS < SETTLE_MS, "the dot is on screen before the row settles");
  // Both clocks start when the row appears, so for every moment the two answers agree: the header's count,
  // the row's final dot colour and its failure badge cannot land in different frames.
  for (const ms of [0, 1, 219, 220, 490, 650, 699, 700, 701, 820, 5000]) {
    const working = headerStatus({ events: 10, done: false, running: false, msSinceAppend: ms }).working;
    assert.equal(isSettling(ms), working, `${ms} ms after the row appeared`);
  }
});

test("only a real step of a run in progress arrives with the in-flight look", () => {
  for (const kind of ["read", "search", "edit", "tool", "test", "fork", "ask", "message"]) assert.equal(arrivesWorking(kind, false), true, kind);
  // a note and a merge are facts the moment they appear: no halo, no flickering mark
  assert.equal(arrivesWorking("note", false), false);
  assert.equal(arrivesWorking("merge", false), false);
  assert.equal(arrivesWorking("open", false), false);
  // nothing is in flight once the run is over, whatever the row is
  for (const kind of ["edit", "test", "message", "done", "note", "merge"]) assert.equal(arrivesWorking(kind, true), false, kind);
});

test("the scroll thumb shows while the log moves and fades after it has been still", () => {
  assert.equal(THUMB_IDLE_MS, 600);
  assert.equal(thumbVisible(undefined), false, "hidden until the log first scrolls");
  assert.equal(thumbVisible(0), true);
  assert.equal(thumbVisible(THUMB_IDLE_MS - 1), true);
  assert.equal(thumbVisible(THUMB_IDLE_MS), false);
  assert.equal(thumbVisible(60_000), false, "a finished, settled log shows no thumb");
  assert.equal(thumbVisible(60_000, true), true, "dragging keeps it");
  assert.equal(thumbVisible(undefined, true), true);
});

test("the scroll thumb is sized by the overflow and stays inside its track", () => {
  assert.equal(thumbBox(440, 440, 0), undefined, "no overflow, no thumb");
  assert.equal(thumbBox(440, 441, 0), undefined);
  const top = thumbBox(440, 880, 0)!;
  const end = thumbBox(440, 880, 440)!;
  const track = 440 - 4 - 3;
  assert.equal(top.top, 4);
  assert.equal(top.height, track / 2, "half the log visible, half the track");
  assert.equal(end.top + end.height, 440 - 3, "at the end it stops 3px above the card's edge");
  assert.equal(top.travel, track - top.height);
  // a very long log keeps a thumb big enough to grab; overscroll never pushes it out of the track
  assert.equal(thumbBox(440, 44_000, 0)!.height, 24);
  assert.equal(thumbBox(440, 880, 9999)!.top, end.top);
  assert.equal(thumbBox(440, 880, -50)!.top, 4);
});

test("rows of one snapshot are revealed one at a time; the first snapshot is shown whole", () => {
  assert.ok(STAGGER_MS >= 100 && STAGGER_MS <= 150);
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
