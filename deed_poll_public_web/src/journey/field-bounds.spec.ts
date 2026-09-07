/**
 * Every free-text field the journey collects must declare a maxLength.
 *
 * Not a style rule. An unbounded form field is bounded by the DATABASE COLUMN instead, and that
 * boundary is enforced at submission — after the applicant has answered fifteen pages, on an
 * error page that invites them to try again. Retrying cannot help: the over-long answer is still
 * in their session and will be rejected identically every time. The applicant is stuck with no
 * way forward and no idea which answer is at fault.
 *
 * Reproduced on `/parentsdetails`: `parentsdetails_text_2` asks the applicant to "state your legal
 * responsibility", inviting a sentence, and lands in `VarChar(100)`. A 152-character answer POSTs
 * with a 302 — accepted, no error — and fails at submission. 24 fields were unbounded this way.
 * Found in adversarial review of Phase 3 (NEW-3).
 *
 * Asserted over the REGISTRY rather than per page, so a new page cannot be added without a limit.
 * The limits themselves are a form decision — see FIELD_BOUNDS in page-definition.ts for how they
 * relate to the columns, which are wider in every case.
 */
import { PAGES } from './page-registry';
import { FIELD_BOUNDS, FieldDefinition } from './page-definition';

/** Field types whose value is free text the applicant types, so length is theirs to choose. */
const FREE_TEXT_TYPES = ['text', 'email', 'tel', 'number'];

const freeTextFields: { page: string; field: FieldDefinition }[] = PAGES.flatMap(
  (page) =>
    page.fields
      .filter((f) => FREE_TEXT_TYPES.includes(f.type))
      .map((field) => ({ page: page.slug, field })),
);

describe('free-text field bounds', () => {
  it('finds free-text fields to check, so an empty sweep cannot pass vacuously', () => {
    // Without this, a change that stopped the filter from matching would make every assertion
    // below disappear and the suite would still be green.
    expect(freeTextFields.length).toBeGreaterThan(20);
  });

  it.each(freeTextFields.map(({ page, field }) => [`${page} ${field.name}`, field]))(
    '%s declares a maxLength',
    (_label, field) => {
      expect((field as FieldDefinition).maxLength).toBeDefined();
    },
  );

  it.each(freeTextFields.map(({ page, field }) => [`${page} ${field.name}`, field]))(
    '%s has a maxLength the narrowest column it can reach will accept',
    (_label, field) => {
      // The real property: no answer this journey ACCEPTS can be rejected by the database. Each
      // type's bound is at or under the narrowest column it reaches — see the table on
      // FIELD_BOUNDS for which column sets which number.
      const f = field as FieldDefinition;
      const bound = FIELD_BOUNDS[f.type];
      // A free-text type with no bound declared at all is the failure this catches, not a
      // reason to skip the field.
      expect(bound).toBeDefined();
      expect(f.maxLength ?? Infinity).toBeLessThanOrEqual(bound ?? 0);
    },
  );
});
