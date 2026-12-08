import { eveChannel } from "eve/channels/eve";
import { localDev } from "eve/channels/auth";

// Local-only example: the eve REPL and HTTP API on localhost.
export default eveChannel({ auth: [localDev()] });
