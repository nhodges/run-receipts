import receipts from "run-receipts";

// Mounting as "receipts" adds the receipts__note / receipts__phase tools, the end-of-turn
// receipt hook, and the live view at /eve/v1/receipts/:sessionId.
export default receipts({ agentName: "Atlas", timeZone: process.env.RECEIPTS_TZ });
