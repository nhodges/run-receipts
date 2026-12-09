import { defineAgent } from "eve";
import { model, modelContextWindowTokens } from "../../model";

export default defineAgent({
  description: "Independently review a checkout change for correctness.",
  defaultTools: false,
  model,
  modelContextWindowTokens,
});
