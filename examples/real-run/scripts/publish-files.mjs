import { mkdir, writeFile } from "node:fs/promises";
import { dirname, join } from "node:path";

function allowed(path, type) {
  const parts = path.split("/");
  if (parts.some(part => !/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(part) || /^(?:scripts|workflows)$/i.test(part))) {
    return false;
  }
  if (type === "file" && path === "README.md") return true;
  if (parts[0] !== "src" && parts[0] !== "test") return false;
  return type === "directory" || (type === "file" && parts.length > 1 && path.endsWith(".js"));
}

/** @param {{path: string, type: string}[]} entries
 * @param {string} tree
 * @param {(path: string) => Promise<{content: string, mode: number}>} snapshot
 * @param {string} manifest
 */
export async function stageFiles(entries, tree, snapshot, manifest) {
  const refused = entries.filter(({ path, type }) =>
    !(path === "package.json" && type === "file") && !allowed(path, type));
  if (refused.length) {
    throw new Error(`Refusing to publish workspace entries: ${refused.map(({ path }) => JSON.stringify(path)).join(", ")}`);
  }
  if (!entries.some(({ path }) => path === "package.json")) {
    throw new Error("Refusing to publish a removed package.json");
  }
  for (const { path, type } of entries) {
    if (type === "directory") continue;
    let file;
    try {
      file = await snapshot(path);
    } catch (error) {
      throw new Error(`Refusing to publish ${JSON.stringify(path)}: ${error instanceof Error ? error.message : String(error)}`);
    }
    const content = Buffer.from(file.content, "base64");
    if (path === "package.json") {
      if (!content.equals(Buffer.from(manifest))) {
        throw new Error("Refusing to publish package.json: contents differ from the baseline");
      }
    } else if (file.mode & 0o111) {
      throw new Error(`Refusing to publish ${JSON.stringify(path)}: executable bit is set`);
    }
    const target = join(tree, path);
    await mkdir(dirname(target), { recursive: true });
    await writeFile(target, content, { mode: 0o644, flag: "wx" });
  }
}
