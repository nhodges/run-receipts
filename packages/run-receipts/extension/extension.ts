import { defineExtension } from "eve/extension";
import { z } from "zod";

export default defineExtension({
  config: z.object({
    /** Where end-of-run receipts are written (relative to the agent's working directory). Set false to skip files. */
    dir: z.union([z.string(), z.literal(false)]).default(".run-receipts"),
    /**
     * Who may open the live view and receipt routes under /eve/v1/receipts/*.
     * - "local": only loopback requests while not in production (default)
     * - "token": requests carrying ?token= or `Authorization: Bearer` equal to `token`
     * - "public": anyone (demo deployments only; receipts contain your run's activity)
     */
    access: z.enum(["local", "token", "public"]).default("local"),
    token: z.string().optional(),
    /** IANA zone for row times, e.g. "Europe/Amsterdam". Defaults to the server's zone. */
    timeZone: z.string().optional(),
    /** Agent name shown on main-lane rows (defaults to the eve agent name). */
    agentName: z.string().optional(),
    /** Show narration ("Reading the code first.") as quoted notes. */
    narration: z.boolean().default(true),
    /** Demo/replay only: stretch elapsed time by this factor so a scripted run reads at minute pace. Unset for real runs. */
    timeScale: z.number().positive().optional(),
  }),
});
