import { constants, closeSync, fstatSync, lstatSync, readFileSync, openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, isAbsolute, join, relative } from "node:path";
import { pathToFileURL } from "node:url";

export const maxBytes = 128 * 1024;
const sensitive = /^(?:\.git|\.(?:env(?:\..*)?|npmrc|netrc|git-credentials|gitconfig|ssh|aws|config|codex.*|claude.*|.*(?:secret|token|credential|password|key).*))$/i;

export function workspacePath(root, path) {
  const parts = path.split("/");
  if (!path || isAbsolute(path) || parts.some(part => !part || part === ".." || sensitive.test(part))) {
    throw new Error("Path is outside the allowed workspace files");
  }
  let target = root;
  for (const part of parts) {
    target = join(target, part);
    try {
      if (lstatSync(target).isSymbolicLink()) throw new Error("Symbolic links are refused");
      const resolved = relative(root, realpathSync(target));
      if (resolved === ".." || resolved.startsWith("../") || isAbsolute(resolved)) {
        throw new Error("Path escapes workspace");
      }
    } catch (error) {
      if (error.code !== "ENOENT" || target !== join(root, path)) throw error;
    }
  }
  return target;
}

export function readBoundedFile(path) {
  const fd = openSync(path, constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_NONBLOCK);
  try {
    const stat = fstatSync(fd);
    if (!stat.isFile() || stat.nlink !== 1 || stat.size > maxBytes) {
      throw new Error("Expected a small regular file with one link");
    }
    const buffer = Buffer.alloc(maxBytes + 1);
    let length = 0;
    while (length < buffer.length) {
      const count = readSync(fd, buffer, length, buffer.length - length, null);
      if (!count) break;
      length += count;
    }
    if (length > maxBytes) throw new Error("File exceeds the size limit");
    return { content: buffer.subarray(0, length), mode: stat.mode & 0o777 };
  } finally {
    closeSync(fd);
  }
}

export function operate(root, kind, input) {
  const { path } = input;
  const target = workspacePath(root, path);
  let previous;
  try {
    previous = readBoundedFile(target);
  } catch (error) {
    if (error.code !== "ENOENT" || kind !== "write") throw error;
  }
  let content = previous?.content.toString("utf8") ?? "";
  if (kind === "snapshot") return { content: previous.content.toString("base64"), mode: previous.mode };
  if (kind === "read") {
    const lines = content ? content.replace(/\n$/, "").split("\n") : [];
    const start = (input.offset ?? 1) - 1;
    return {
      path,
      content: lines.slice(start, start + (input.limit ?? lines.length))
        .map((line, index) => `${start + index + 1}: ${line}`).join("\n"),
      truncated: start + (input.limit ?? lines.length) < lines.length,
    };
  }
  if (kind === "write") content = input.content;
  if (kind === "edit") {
    for (const { oldText, newText } of input.edits) {
      const index = content.indexOf(oldText);
      if (index < 0 || content.indexOf(oldText, index + 1) >= 0) {
        throw new Error("Each oldText must match exactly once");
      }
      content = content.slice(0, index) + newText + content.slice(index + oldText.length);
      if (Buffer.byteLength(content) > maxBytes) throw new Error("File exceeds the size limit");
    }
  }
  if (Buffer.byteLength(content) > maxBytes) throw new Error("File exceeds the size limit");
  const temporary = join(dirname(target), `.${basename(target)}.${randomUUID()}`);
  writeFileSync(temporary, content, { flag: "wx", mode: previous?.mode ?? 0o644 });
  try {
    renameSync(temporary, target);
  } finally {
    rmSync(temporary, { force: true });
  }
  return kind === "edit" ? { path, replacements: input.edits.length } : { path, existed: !!previous };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  try {
    process.stdout.write(JSON.stringify(operate(realpathSync(process.cwd()), process.argv[2], JSON.parse(readFileSync(0, "utf8")))));
  } catch (error) {
    process.stdout.write(JSON.stringify({ error: error.code ?? error.message }));
  }
}
