/**
 * `/minorsconsentletter` — the minor's own letter of consent, owed only by a minor who is 16 or 17 today
 * (`.business_context/MoJ_forms/journey-map.md` §5.1; plan `docs/plans/20261214-citizen-minor-journey.md`, decision 10).
 *
 * On the route exactly when `/minorsdateofbirthandstatus` derives 16 or 17, so the upload evidence gate at check your
 * answers covers its files by routing alone. Holds files as `/consentlettertolodgeonbehalfofanadult` does; the spec's
 * extra `text/rtf` is not accepted, because the api stores only its five types.
 */
import type { PageDefinition } from "../page-definition.js";

export const minorsconsentletter: PageDefinition = {
  id: "minorsconsentletter",
  path: "/minorsconsentletter",
  section: 3,
  backLink: "/minorsdateofbirthandstatus",
  fields: [{ name: "minorsconsentletter_multiupload_1", type: "multiupload", required: true }],
  next: () => "/ajnationality"
};
