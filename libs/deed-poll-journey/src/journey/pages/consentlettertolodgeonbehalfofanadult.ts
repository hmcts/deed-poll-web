/**
 * `/consentlettertolodgeonbehalfofanadult` — the consent letter, on the on-behalf branch only
 * (`.business_context/MoJ_forms/journey-map.md` §4.4).
 *
 * Holds files exactly as `/ajuploadsupporting` does — same limits, same held-count requiredness — and so is
 * caught by the same upload evidence gate at check your answers: nothing stores a held file yet.
 */
import type { PageDefinition } from "../page-definition.js";

export const consentlettertolodgeonbehalfofanadult: PageDefinition = {
  id: "consentlettertolodgeonbehalfofanadult",
  path: "/consentlettertolodgeonbehalfofanadult",
  section: 1,
  backLink: "/ajyourself",
  fields: [{ name: "consentlettertolodgeonbehalfofanadult_multiupload_1", type: "multiupload", required: true }],
  next: () => "/legalrepresentative"
};
