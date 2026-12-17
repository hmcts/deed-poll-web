/**
 * `/onbehalfofminordeclaration` — the declaration made on the minor's behalf
 * (`.business_context/MoJ_forms/journey-map.md` §5.1).
 *
 * Minor journey only, after the citizenship section. The statements above the checkbox are the legal
 * substance of the deed and live in the route's copy; this definition holds only the one checkbox.
 *
 * The spec's back link is `/ajnationalityact`, which is consciously not served (see `../page-registry.ts`).
 * The route walk resolves Back to `/citizenshipsection`; this is the fallback for a deep link.
 */
import type { PageDefinition } from "../page-definition.js";

/** The captured sentence, submitted in both languages: values are spec values, so only the option `text` is translated. */
export const ONBEHALFOFMINOR_DECLARATION = "By ticking this box I/we hereby declare on behalf of the minor that I/we agree to the above statements.";

export const onbehalfofminordeclaration: PageDefinition = {
  id: "onbehalfofminordeclaration",
  path: "/onbehalfofminordeclaration",
  section: 5,
  backLink: "/citizenshipsection",
  fields: [
    {
      name: "onbehalfofminordeclaration_checkboxes_1",
      type: "checkboxes",
      required: true,
      options: [{ value: ONBEHALFOFMINOR_DECLARATION }]
    }
  ],
  next: () => "/supporting-documents-if-applying-to-change-the-name-of-a-minor"
};
