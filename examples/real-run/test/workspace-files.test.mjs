import assert from "node:assert/strict";
import { mkdtempSync, mkdirSync, renameSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { maxBytes, operate, readBoundedFile, withWorkspaceFile } from "../scripts/workspace-files.mjs";

for (const [name, kind, path] of [
  ["absolute", "read", root => join(root, "allowed")],
  ["parent traversal", "read", () => "src/../../outside"],
  ["symlink", "read", () => "link/file"],
  [".git", "write", () => ".git/config"],
  ["credential dotfile", "write", () => "src/.env.local"],
]) {
  test(`refuses ${name}`, t => {
    const root = mkdtempSync(join(tmpdir(), "workspace-files-"));
    t.after(() => rmSync(root, { recursive: true, force: true }));
    mkdirSync(join(root, "src"));
    mkdirSync(join(root, ".git"));
    writeFileSync(join(root, "allowed"), "allowed");
    symlinkSync(tmpdir(), join(root, "link"));
    assert.throws(() => operate(root, kind, { path: path(root), content: "blocked" }),
      /outside the allowed|ENOTDIR/);
  });
}

test("preserves receipt file results and caps writes", t => {
  const root = mkdtempSync(join(tmpdir(), "workspace-files-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const path = "file";
  assert.deepEqual(operate(root, "write", { path, content: "old\n" }), { path, existed: false });
  assert.deepEqual(operate(root, "edit", { path, edits: [{ oldText: "old", newText: "new" }] }),
    { path, replacements: 1 });
  assert.deepEqual(operate(root, "read", { path }), { path, content: "1: new", truncated: false });
  assert.throws(() => operate(root, "write", { path, content: "a".repeat(maxBytes + 1) }), /size limit/);
});

test("holds the opened parent when its pathname is replaced by a symlink", t => {
  const root = mkdtempSync(join(tmpdir(), "workspace-files-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  mkdirSync(join(root, "src"));
  mkdirSync(join(root, "decoy"));
  writeFileSync(join(root, "src", "file"), "original");
  writeFileSync(join(root, "decoy", "file"), "decoy");
  withWorkspaceFile(root, "src/file", target => {
    renameSync(join(root, "src"), join(root, "moved"));
    symlinkSync(join(root, "decoy"), join(root, "src"));
    assert.equal(readBoundedFile(target).content.toString(), "original");
  });
});
