import { constants, closeSync, fstatSync, readdirSync, readFileSync, openSync, readSync, realpathSync, renameSync, rmSync, writeFileSync } from "node:fs";
import { randomUUID } from "node:crypto";
import { basename, dirname, isAbsolute, join } from "node:path";
import { pathToFileURL } from "node:url";

export const maxBytes = 128 * 1024;
const sensitive = /^(?:\.git|\.(?:env(?:\..*)?|npmrc|netrc|git-credentials|gitconfig|ssh|aws|config|codex.*|claude.*|.*(?:secret|token|credential|password|key).*))$/i;

const directoryFlags = constants.O_RDONLY | constants.O_NOFOLLOW | constants.O_DIRECTORY;

function withDirectory(path, action) {
  const fd = openSync(path, directoryFlags);
  try {
    return action(`/proc/self/fd/${fd}`);
  } finally {
    closeSync(fd);
  }
}

export function withWorkspaceFile(root, path, action) {
  const parts = path.split("/");
  if (!path || isAbsolute(path) || parts.some(part => !part || part === "." || part === ".." || sensitive.test(part))) {
    throw new Error("Path is outside the allowed workspace files");
  }
  function descend(directory, index) {
    const target = join(directory, parts[index]);
    if (index === parts.length - 1) return action(target);
    return withDirectory(target, parent => descend(parent, index + 1));
  }
  return withDirectory(root, directory => descend(directory, 0));
}

export function inventory(root) {
  const entries = [];
  function scan(directory, prefix) {
    for (const entry of readdirSync(directory, { withFileTypes: true, encoding: "buffer" })) {
      const name = entry.name.toString("utf8");
      if (!Buffer.from(name).equals(entry.name)) throw new Error("Workspace contains a non-UTF-8 filename");
      if (!prefix && name === ".git") continue; // Masked by workspace-shell.
      const path = prefix + name;
      const type = entry.isDirectory() ? "directory" : entry.isFile() ? "file" : "other";
      entries.push({ path, type });
      if (entries.length > 256) throw new Error("Too many workspace entries to publish");
      if (type === "directory") {
        withDirectory(join(directory, name), child => scan(child, path + "/"));
      }
    }
  }
  withDirectory(root, directory => scan(directory, ""));
  return entries;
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
  return withWorkspaceFile(root, path, target => operateOnFile(target, kind, input));
}

function operateOnFile(target, kind, input) {
  const { path } = input;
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
    const root = realpathSync(process.cwd());
    const kind = process.argv[2];
    const input = JSON.parse(readFileSync(0, "utf8"));
    process.stdout.write(JSON.stringify(kind === "inventory" ? inventory(root) : operate(root, kind, input)));
  } catch (error) {
    process.stdout.write(JSON.stringify({ error: error.code ?? error.message }));
  }
}
