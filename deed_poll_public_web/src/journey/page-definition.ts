/**
 * A page of the applicant journey, described as data.
 *
 * The spec has 25 pages that differ almost entirely in their fields and their next-page
 * rule, not in behaviour. Describing them as data rather than 25 near-identical controllers
 * means the GET/POST/validate/render logic is written and tested once, and adding a page is
 * a matter of transcribing its spec row. It also keeps each page's definition sitting next
 * to the spec it came from.
 *
 * Field names are the SPEC names (`journeytype_radios_1`) — see journey-session.ts.
 */
import { Answers } from './journey-session';

export type FieldType =
  | 'radios'
  | 'checkboxes'
  | 'text'
  | 'email'
  | 'number'
  | 'tel'
  | 'date'
  | 'address'
  | 'multiupload';

/**
 * The parts of an `address` composite, matching what MoJ Forms renders and submits
 * (`answers[field][address_line_one]` etc.) — verified against the captured
 * /applicantsaddress page.
 *
 * `required` is per-part: an address is unusable without a first line, town and postcode, but
 * line 2 and county are genuinely optional. Country is required because the captured service
 * asks for it and the deed is posted to this address.
 *
 * `maxLength` bounds every part. Without them an address line was unbounded all the way into
 * Postgres — the composite validation branch returned before the scalar length check ever ran.
 * Found in adversarial review of Phase 1.
 *
 * These limits are a FORM decision, not a schema mirror. The shared schema's address columns
 * (`applicantAddress1`, `applicantTownCity`, `applicantPostcode`, `applicantBuildingNoName` in
 * power_app_nest/prisma/schema.prisma) are unbounded `text` — an earlier version of this
 * comment claimed they were `VarChar(100)`, which was simply wrong, and a Phase 3 author would
 * have trusted it. 100 characters holds any real address line; 10 holds any UK postcode
 * including a space.
 *
 * Note the mismatch runs the other way for names: `newForename` and its siblings ARE
 * `VarChar(1000)`, while the form's name fields carry no `maxLength` at all — so an over-long
 * name still fails at the database rather than in the form. Worth closing in Phase 2.
 */
export const ADDRESS_PARTS = [
  { key: 'address_line_one', label: 'Address line 1', required: true, maxLength: 100 },
  {
    key: 'address_line_two',
    label: 'Address line 2 (optional)',
    required: false,
    maxLength: 100,
  },
  { key: 'city', label: 'Town or city', required: true, maxLength: 100 },
  { key: 'county', label: 'County (optional)', required: false, maxLength: 100 },
  { key: 'postcode', label: 'Postcode', required: true, width: '10', maxLength: 10 },
  { key: 'country', label: 'Country', required: true, maxLength: 100 },
] as const;

/**
 * The maxLength every free-text field gets, by field type, and the column that sets it.
 *
 * An unbounded form field is bounded by the DATABASE COLUMN instead, and that boundary is enforced
 * at submission — after fifteen pages, on an error page inviting a retry that cannot possibly
 * work, because the over-long answer is still in the session. `/parentsdetails` asked the
 * applicant to "state your legal responsibility", inviting a sentence, into `VarChar(100)`: a
 * 152-character answer was accepted with a 302 and failed at the database. 24 fields were
 * unbounded this way. Found in adversarial review of Phase 3 (NEW-3).
 *
 * Declared by TYPE rather than per field so a new page inherits a bound instead of needing one
 * remembered; `field-bounds.spec.ts` asserts over the whole registry that none is missing.
 *
 * The numbers are FORM decisions, chosen to be at or under the narrowest column each type can
 * reach, and deliberately generous within that:
 *
 * | Type | Limit | Narrowest column reached | Why |
 * |---|---|---|---|
 * | `text` | 100 | `parentRelationship`, `secondParentRelationship` — `VarChar(100)` | Also holds any real name; the name columns are `VarChar(1000)`, so this is stricter than needed there and cannot drift. |
 * | `email` | 256 | `applicantEmail`, `representativeEmail` — unbounded `text` | The practical limit on an address (RFC 5321 path). Already set on both email fields; recorded here so it is a rule, not two coincidences. |
 * | `tel` | 30 | `applicantTelephone` — unbounded `text` | Holds an international number with spaces, `+` and an extension. |
 * | `number` | 4 | `ageOfMinor` — `Int` | An age. Four digits, so `max: 17` is what rejects an implausible one and this only stops a number too large for `Int`. |
 *
 * Every limit is below its column, so no answer this journey accepts can be rejected by the
 * database. That is the property worth having — not that some number is present.
 */
export const FIELD_BOUNDS: Record<string, number> = {
  text: 100,
  email: 256,
  tel: 30,
  number: 4,
};

/** The parts of a `date` composite, as govukDateInput names them. */
export const DATE_PARTS = [
  { key: 'day', label: 'Day', width: '2' },
  { key: 'month', label: 'Month', width: '2' },
  { key: 'year', label: 'Year', width: '4' },
] as const;

export interface FieldOption {
  value: string;
  text: string;
  hint?: string;
}

export interface FieldDefinition {
  /** Spec field name, e.g. `journeytype_radios_1`. */
  name: string;
  type: FieldType;
  /** For radios/checkboxes/date/address — the fieldset legend. */
  legend?: string;
  /** For single inputs — the label. */
  label?: string;
  /** True when this field's legend/label is the page's h1 (single-question pages). */
  legendIsPageHeading?: boolean;
  hint?: string;
  required: boolean;
  /** Shown in the error summary and against the field when validation fails. */
  errorMessage?: string;
  options?: FieldOption[];
  /** Longest permitted value, mirroring the spec's max_length where one is recorded. */
  maxLength?: number;
  /** Numeric upper bound, e.g. the minor age cap of 17. */
  max?: number;
  /** Width modifier class suffix, e.g. '10' → govuk-input--width-10. */
  widthClass?: string;
  /** `autocomplete` attribute — set for tel/email/postcode per GOV.UK guidance. */
  autocomplete?: string;
  /**
   * For `date` fields: must the date be in the past?
   *
   * Defaults to true, since every date this service collects today is a date of birth. Made
   * explicit rather than hard-coded in the validator because a forward-looking date would
   * otherwise be silently rejected — a landmine a comment cannot hold. Raised in adversarial
   * review of Phase 1.
   */
  mustBePast?: boolean;
  /**
   * Makes this field required only when another field holds one of the listed values.
   *
   * Exists for `/ajnationalityact`: the captured service pairs "None of the above apply" with an
   * OPTIONAL free-text box, so an applicant can select it, type nothing, and submit a record
   * with **no citizenship section at all** — the defect integrity test I-1 asserts against.
   * Fidelity to the spec stops at data integrity: reproducing a hole that lets an unusable
   * record reach the database is not parity, it is a bug.
   */
  requiredWhen?: { field: string; hasValue: string[] };
}

export type PageType =
  | 'singlequestion'
  | 'multiplequestions'
  | 'content'
  | 'checkanswers';

export interface PageDefinition {
  /** Spec slug, e.g. `/journeytype`. Also the route path. */
  slug: string;
  /** Spec title. The harness (P-nh) compares this to the rendered h1. */
  title: string;
  pageType: PageType;
  /** Previous page, or null for the first page of the service. */
  backLink: string | null;
  fields: FieldDefinition[];
  /** Body copy for content pages, as pre-rendered Nunjucks include name. */
  template?: string;
  /**
   * True when the page has a file input, so the form needs
   * `enctype="multipart/form-data"`.
   *
   * form-page.njk already reads this. It was missing from this interface, so it was always
   * undefined and the enctype never rendered — an upload page would have posted an empty
   * body with no error, which is expensive to debug. Derived automatically below rather than
   * set by hand, so it cannot drift from the fields.
   */
  hasUpload?: boolean;
  /** Next slug for the given answers. */
  next: (answers: Answers) => string;
}

/** Field names on a page, for reading a posted body. */
export function fieldNames(page: PageDefinition): string[] {
  return page.fields.map((f) => f.name);
}

/**
 * Derive `hasUpload` from the fields, so a page definition cannot declare one and carry the
 * other, and apply the default maxLength for each free-text field's type.
 *
 * Applied by the registry to every page, which is what makes the bound a property of the service
 * rather than of the 24 pages someone remembered to edit. A page may still state its own
 * `maxLength` — an explicit value is never overwritten — but omitting one no longer means
 * unbounded. See FIELD_BOUNDS.
 */
export function withDerivedFlags(page: PageDefinition): PageDefinition {
  return {
    ...page,
    hasUpload: page.fields.some((f) => f.type === 'multiupload'),
    fields: page.fields.map((f) =>
      f.maxLength === undefined && FIELD_BOUNDS[f.type] !== undefined
        ? { ...f, maxLength: FIELD_BOUNDS[f.type] }
        : f,
    ),
  };
}
