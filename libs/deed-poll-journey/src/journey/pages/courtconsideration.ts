/**
 * `/courtconsideration` — anything the citizen wants the court to consider, on both routes
 * (`docs/plans/20261218-citizen-court-consideration.md`).
 *
 * Not in the captured service: the business added it on 2026-12-17 so an applicant can ask, chiefly, that their change
 * of name is not published in The Gazette. Nothing is decided here; the answers go to the draft and the api stores them
 * on the case for staff to read.
 *
 * The values are the api's codes, never the copy, so they do not change with the language or the route. "Tell us more"
 * is one text area below the checkboxes rather than a conditional reveal: a reveal belongs to one checkbox and this
 * serves five (plan decision 5).
 */
import type { Answers } from "../answer-store.js";
import type { PageDefinition } from "../page-definition.js";

export const COURT_CONSIDERATION_FIELD = "courtconsideration_checkboxes_1";
export const COURT_CONSIDERATION_TEXT_FIELD = "courtconsideration_textarea_1";
export const COURT_CONSIDERATION_NONE = "None";

/** Every code except `None`, in the order the api lists them. */
export const COURT_CONSIDERATION_REASONS = ["NonPublication", "DomesticAbuse", "SeparatedOrEstranged", "DeclarantRequirementsNotMet", "Other"];

export const courtconsideration: PageDefinition = {
  id: "courtconsideration",
  path: "/courtconsideration",
  backLink: "/ajuploadsupporting",
  fields: [
    {
      name: COURT_CONSIDERATION_FIELD,
      type: "checkboxes",
      required: true,
      options: [...COURT_CONSIDERATION_REASONS.map((value) => ({ value })), { value: COURT_CONSIDERATION_NONE, exclusive: true }]
    },
    {
      name: COURT_CONSIDERATION_TEXT_FIELD,
      type: "textarea",
      required: false,
      requiredWhen: { field: COURT_CONSIDERATION_FIELD, hasValue: COURT_CONSIDERATION_REASONS },
      // The api refuses this text alongside `None`, so a citizen who typed and then chose "No" must not carry it to payment.
      clearedWhen: { field: COURT_CONSIDERATION_FIELD, hasValue: [COURT_CONSIDERATION_NONE] }
    }
  ],
  next: (answers: Answers) => (hasReason(answers) ? "/courtconsiderationdocuments" : "/ajconsent")
};

function hasReason(answers: Answers): boolean {
  const value = answers[COURT_CONSIDERATION_FIELD];
  const selected = typeof value === "string" ? [value] : Array.isArray(value) ? value : [];
  return selected.some((code) => COURT_CONSIDERATION_REASONS.includes(code));
}
