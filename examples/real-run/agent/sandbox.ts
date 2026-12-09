import { realpathSync } from "node:fs";
import { resolve } from "node:path";
import { defineSandbox } from "eve/sandbox";
import { HostSandbox } from "eve/sandbox/host";

export const workspace = realpathSync(process.env.REAL_RUN_WORKSPACE ?? "");
export const gitDir = realpathSync(process.env.REAL_RUN_GIT_DIR ?? "");
export const environment = HostSandbox.environment({
  inheritEnv: false,
  shell: resolve("scripts/workspace-shell"),
});
export default defineSandbox(() => environment.open({
  cwd: workspace,
  env: { REAL_RUN_WORKSPACE: workspace, REAL_RUN_GIT_DIR: gitDir },
}));
