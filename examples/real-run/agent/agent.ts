import { defineAgent } from "eve";
import { model, modelContextWindowTokens } from "./model";

export default defineAgent({ defaultTools: false, model, modelContextWindowTokens });
