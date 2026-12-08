import { defineSandbox } from "eve/sandbox";
import { HostSandbox } from "eve/sandbox/host";

// The example edits a throwaway copy of ./fixture (made by scripts/demo.mjs) with the real
// file tools and runs its real test suite with `node --test`.
export const environment = HostSandbox.environment({ inheritEnv: false });
export default defineSandbox(() =>
  environment.open({
    cwd: process.env.DEMO_WORKSPACE ?? ".demo-workspace",
    env: { PATH: process.env.PATH, HOME: process.env.HOME, NO_COLOR: "1" },
  }),
);
