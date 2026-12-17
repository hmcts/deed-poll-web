/**
 * `/contacttelephonenumber` — a number the service can call about the application
 * (`.business_context/MoJ_forms/journey-map.md` §6).
 *
 * **Spec defect D1, fixed rather than ported.** The captured field is a MoJ Forms `number` component
 * with `validation: {number: true}`, rendered as `type="text"` with no `inputmode` and no
 * `autocomplete`. That combination rejects the leading `+`, the spaces and the parentheses people
 * routinely type into a phone field, and offers no numeric keypad on a phone.
 *
 * So the type here is `tel`, which `page-validation.ts` deliberately excludes from the numeric rule
 * and `journey-fields.njk` renders as `type="tel" autocomplete="tel"` — GOV.UK's phone-numbers
 * pattern. The field NAME keeps the captured `_number_1` suffix: the harness matches by name, and
 * renaming it would look like a missing field rather than a fixed one.
 *
 * `maxLength` comes from the `tel` bound in `FIELD_BOUNDS`, not from a length rule in the spec —
 * the captured field has none, and an unbounded field is bounded by whatever the API accepts instead.
 */
import type { PageDefinition } from "../page-definition.js";

export const contacttelephonenumber: PageDefinition = {
  id: "contacttelephonenumber",
  path: "/contacttelephonenumber",
  section: 6,
  backLink: "/submittersemailaddress",
  fields: [
    {
      name: "contacttelephonenumber_number_1",
      type: "tel",
      required: true,
      autocomplete: "tel",
      // The captured `width_class_input: "10"`, so the input is as wide as the answer needs.
      widthClass: "10"
    }
  ],
  next: () => "/check-answers"
};
