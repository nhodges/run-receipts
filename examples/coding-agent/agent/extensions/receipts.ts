import receipts from "run-receipts";

// Mounting as "receipts" adds the receipts__note / receipts__phase tools, the end-of-turn
// receipt hook, and the live view at /eve/v1/receipts/:sessionId.
// DEMO_TIME_SCALE (set by scripts/demo.mjs) stretches the scripted run's clock so its rows read a minute apart.
export default receipts({ agentName: "Atlas", dir: process.env.DEMO_RECEIPTS_DIR, timeZone: process.env.RECEIPTS_TZ, timeScale: Number(process.env.DEMO_TIME_SCALE) || undefined });
