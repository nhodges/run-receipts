import { defineAgent } from "eve";
import { model, modelContextWindowTokens } from "./model";

export default defineAgent({ model, modelContextWindowTokens });
