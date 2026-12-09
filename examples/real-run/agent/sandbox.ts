import { realpathSync } from "node:fs";
import { basename, dirname, isAbsolute, relative, resolve } from "node:path";
import { defineSandbox } from "eve/sandbox";
import { HostSandbox } from "eve/sandbox/host";

function requiredPath(name: string) {
  const value = process.env[name];
  if (!value || !isAbsolute(value)) throw new Error(`${name} must be an absolute path`);
  return realpathSync(value);
}

export const workspace = requiredPath("REAL_RUN_WORKSPACE");
const gitDir = requiredPath("REAL_RUN_GIT_DIR");
function contains(parent: string, child: string) {
  const path = relative(parent, child);
  return path === "" || (!isAbsolute(path) && path !== ".." && !path.startsWith("../"));
}
if (contains(workspace, gitDir) || contains(gitDir, workspace) ||
    ["/usr", "/tmp"].some(path => contains(workspace, path) || contains(path, workspace))) {
  throw new Error("Workspace and Git storage must be separate, outside /usr and /tmp");
}

export const shell = resolve("scripts/workspace-shell");
export const sandboxEnv = {
  REAL_RUN_WORKSPACE: workspace,
  REAL_RUN_FILE_HELPER: resolve("scripts/workspace-files.mjs"),
  REAL_RUN_NODE: realpathSync(process.execPath),
  REAL_RUN_NPM: requiredPath("REAL_RUN_NPM"),
};
if (contains(workspace, sandboxEnv.REAL_RUN_NODE) || contains(workspace, sandboxEnv.REAL_RUN_NPM) ||
    basename(sandboxEnv.REAL_RUN_NPM) !== "npm-cli.js" || basename(dirname(sandboxEnv.REAL_RUN_NPM)) !== "bin") {
  throw new Error("Use a trusted Node installation and npm-cli.js");
}

export const environment = HostSandbox.environment({ inheritEnv: false, shell });
export default defineSandbox(() => environment.open({ cwd: workspace, env: sandboxEnv }));
