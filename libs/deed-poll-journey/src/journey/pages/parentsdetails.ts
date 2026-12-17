/**
 * `/parentsdetails` — the person with parental responsibility, who is also the submitter
 * (`.business_context/MoJ_forms/journey-map.md` §5.1).
 *
 * The field ids are not in rendered order (`text_5`, `text_6`, `text_4`, `text_2`): the captured page was
 * edited in the MoJ Forms editor, and the spec says to keep its ids so the data model matches the live one.
 *
 * The name is the submitter's own, so it carries the GOV.UK names pattern's `autocomplete` tokens, as
 * `/ajoldname` does. The address takes its parts and postcode rule from `ADDRESS_PARTS`, as `/applicantsaddress` does.
 */
import type { PageDefinition } from "../page-definition.js";

export const parentsdetails: PageDefinition = {
  id: "parentsdetails",
  path: "/parentsdetails",
  section: 1,
  backLink: "/journeytype",
  fields: [
    { name: "parentsdetails_text_5", type: "text", required: true, autocomplete: "given-name" },
    { name: "parentsdetails_text_6", type: "text", required: false, autocomplete: "additional-name" },
    { name: "parentsdetails_text_4", type: "text", required: true, autocomplete: "family-name" },
    { name: "parentsdetails_text_2", type: "text", required: true },
    { name: "parentsdetails_address_1", type: "address", required: true },
    {
      name: "parentsdetails_radios_1",
      type: "radios",
      required: true,
      options: [{ value: "Yes" }, { value: "No" }]
    }
  ],
  next: (answers) => (answers.parentsdetails_radios_1 === "Yes" ? "/additionalparentdetails" : "/minorsnewname")
};
