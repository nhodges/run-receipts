import assert from "node:assert/strict";
import { chmodSync, mkdtempSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { test } from "node:test";
import { stageFiles } from "../scripts/publish-files.mjs";
import { inventory, operate } from "../scripts/workspace-files.mjs";

const manifest = '{"scripts":{"test":"node --test"}}\n';

function setup(t) {
  const root = mkdtempSync(join(tmpdir(), "publish-files-"));
  t.after(() => rmSync(root, { recursive: true, force: true }));
  const workspace = join(root, "workspace");
  const tree = join(root, "tree");
  mkdirSync(workspace);
  mkdirSync(tree);
  mkdirSync(join(workspace, "src"));
  writeFileSync(join(workspace, ".git"), "masked metadata");
  writeFileSync(join(workspace, "package.json"), manifest, { mode: 0o644 });
  writeFileSync(join(workspace, "src", "checkout.js"), "checkout fix\n");
  return { workspace, tree, stage: async () => stageFiles(inventory(workspace), tree,
    async path => operate(workspace, "snapshot", { path }), manifest) };
}

test("stages allowed files with a byte-identical mode 0600 manifest", async t => {
  const { workspace, tree, stage } = setup(t);
  chmodSync(join(workspace, "package.json"), 0o600);
  await stage();
  assert.deepEqual(readdirSync(tree).sort(), ["package.json", "src"]);
  assert.equal(readFileSync(join(tree, "package.json"), "utf8"), manifest);
  assert.equal(readFileSync(join(tree, "src", "checkout.js"), "utf8"), "checkout fix\n");
});

test("reports forbidden directories and files before staging", async t => {
  const { workspace, tree, stage } = setup(t);
  mkdirSync(join(workspace, ".github", "workflows"), { recursive: true });
  writeFileSync(join(workspace, ".github", "workflows", "call.yml"), "");
  mkdirSync(join(workspace, "scripts"));
  writeFileSync(join(workspace, "src", ".env"), "");
  writeFileSync(join(workspace, "src", "setup.sh"), "");
  await assert.rejects(stage, error => [".github/workflows/call.yml", "scripts", "src/.env", "src/setup.sh"]
    .every(path => error.message.includes(JSON.stringify(path))));
  assert.deepEqual(readdirSync(tree), []);
});

test("refuses non-regular entries at otherwise publishable paths", async t => {
  const { workspace, tree, stage } = setup(t);
  symlinkSync("checkout.js", join(workspace, "src", "link.js"));
  await assert.rejects(stage, /src\/link\.js/);
  assert.deepEqual(readdirSync(tree), []);
});

test("refuses changed or deleted manifests", async t => {
  const { workspace, stage } = setup(t);
  const path = join(workspace, "package.json");
  chmodSync(path, 0o600);
  writeFileSync(path, "{}");
  await assert.rejects(stage, /package\.json: contents differ from the baseline/);
  rmSync(path);
  await assert.rejects(stage, /removed package\.json/);
});

test("refuses an executable JavaScript file", async t => {
  const { workspace, stage } = setup(t);
  writeFileSync(join(workspace, "src", "setup.js"), "", { mode: 0o755 });
  await assert.rejects(stage, /"src\/setup\.js": executable bit is set/);
});
