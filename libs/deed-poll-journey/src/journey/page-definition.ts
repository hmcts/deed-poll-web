/**
 * A page of the applicant journey, described as data.
 *
 * The captured service has 25 pages (`.business_context/MoJ_forms/journey-map.md` §3) that
 * differ almost entirely in their fields and their next-page rule, not in behaviour. Describing
 * them as data means the validate/store/route logic is written and tested once, and adding a
 * page is a matter of transcribing its spec row.
 *
 * Definitions carry **no citizen-facing copy**. Titles, labels, legends, hints, option text and
 * error messages live in each page file's `en`/`cy` objects and are merged in by `localisePage`,
 * so the same structure serves both languages — see `.claude/rules/frontend.md`.
 *
 * Field names are the SPEC names (`ajnewname_text_1`). The conformance harness matches by name
 * suffix, so these are not free to rename.
 */
import type { Answers } from "./answer-store.js";

/**
 * The default maxLength every free-text field gets, by field type.
 *
 * Declared by TYPE rather than per field so a new page inherits a bound instead of needing one
 * remembered. An unbounded form field is bounded by whatever `deed-poll-api` accepts instead, and
 * that boundary is enforced at submission — after fifteen pages, on an error page inviting a retry
 * that cannot work, because the over-long answer is still in the session. 24 fields were unbounded
 * this way in the prototype.
 *
 * A page may still state its own `maxLength`; an explicit value is never overwritten.
 */
export const FIELD_BOUNDS: Record<string, number> = {
  text: 100,
  email: 256,
  tel: 30,
  number: 4,
  textarea: 1000
};

/**
 * The parts of an `address` composite, matching what MoJ Forms renders and submits
 * (`answers[field][address_line_one]`) — verified against the captured `/applicantsaddress`.
 *
 * `required` is per-part: an address is unusable without a first line, town and postcode, but
 * line 2 and county are genuinely optional. Country is required because the deed is posted to
 * this address. `maxLength` bounds every part, so a composite cannot escape the length rules the
 * scalar path applies.
 *
 * `autocomplete` and `classes` are the values the GOV.UK addresses pattern specifies, and are the
 * same ones the captured service emits — a browser that can fill an address should fill this one.
 */
export const ADDRESS_PARTS = [
  { key: "address_line_one", required: true, maxLength: 100, autocomplete: "address-line1", classes: "" },
  { key: "address_line_two", required: false, maxLength: 100, autocomplete: "address-line2", classes: "" },
  { key: "city", required: true, maxLength: 100, autocomplete: "address-level2", classes: "govuk-!-width-two-thirds" },
  { key: "county", required: false, maxLength: 100, autocomplete: "address-level1", classes: "govuk-!-width-two-thirds" },
  { key: "postcode", required: true, maxLength: 10, autocomplete: "postal-code", classes: "govuk-input--width-10" },
  { key: "country", required: true, maxLength: 100, autocomplete: "country-name", classes: "govuk-!-width-two-thirds" }
] as const;

/** The parts of a `date` composite, as `govukDateInput` names them. */
export const DATE_PARTS = [
  { key: "day", widthClass: "2" },
  { key: "month", widthClass: "2" },
  { key: "year", widthClass: "4" }
] as const;

/** Field names on a page, for reading a posted body and for deciding what a page may overwrite. */
export function fieldNames(page: PageDefinition): readonly string[] {
  return page.fields.map((field) => field.name);
}

/**
 * Drop the parts of a composite answer that the page does not render.
 *
 * A composite arrives as whatever object the body parser built out of `answers[field][part]`, so a
 * crafted request can name a part that does not exist. An unknown key had no entry in `ADDRESS_PARTS` or
 * `DATE_PARTS`, so nothing bounded its length: it validated, was stored on the journey, appeared on the
 * summary via `Object.values`, and was forwarded to `deed-poll-api` at submission. That is the same hole
 * `FIELD_BOUNDS` closes for scalar fields, and it is closed here rather than in the validator so the
 * value that is STORED is the value that was checked.
 *
 * Silently dropped rather than reported as an error: these are keys no applicant can have typed, so
 * there is no mistake to explain and no field to point an error summary at.
 */
export function narrowComposites(page: PageDefinition, answers: Answers): Answers {
  const narrowed: Answers = { ...answers };

  for (const field of page.fields) {
    const keys = compositeKeys(field.type);
    const value = narrowed[field.name];
    if (!keys || typeof value !== "object" || value === null || Array.isArray(value)) continue;

    const parts: Record<string, string> = {};
    for (const { key } of keys) {
      if (value[key] !== undefined) parts[key] = value[key];
    }

    if (Object.keys(parts).length === 0) delete narrowed[field.name];
    else narrowed[field.name] = parts;
  }

  return narrowed;
}

/**
 * Store every checkboxes answer as a list, however many boxes were ticked.
 *
 * A form that posts one ticked box sends a bare string, two or more a list. Validation already reads
 * both as a list, but the posted value was what was stored, so a single ticked box reached
 * `deed-poll-api` as a string — and its submit read the declaration only from a list, refusing every
 * paid application on `ajconsent_checkboxes_1` (2026-12-13). Stored as the shape it is validated as,
 * so the draft says what the field is rather than how many boxes the citizen ticked.
 *
 * Answers already saved as a string still read back: rendering and the summary accept both shapes.
 */
export function listCheckboxes(page: PageDefinition, answers: Answers): Answers {
  const listed: Answers = { ...answers };

  for (const field of page.fields) {
    const value = listed[field.name];
    if (field.type !== "checkboxes") continue;
    if (typeof value === "string") listed[field.name] = [value];
    // `answers[field][x]=…` parses to an object. Validation read its values while routing and `requiredWhen` saw no
    // list, so a reason could skip its explanation; it is stored, and read, as the list it was validated as.
    else if (typeof value === "object" && value !== null && !Array.isArray(value)) listed[field.name] = Object.values(value);
  }

  return listed;
}

/**
 * Remove the page's fields whose `clearedWhen` trigger holds one of its values.
 *
 * Applied to what the page will store before it is validated, so a field the answer has made irrelevant is neither
 * refused nor kept: an absent field is deleted from the journey and saved to the draft as `null`. Without it, text a
 * citizen typed before choosing "No, there is nothing else" stays on the draft and the api refuses it at payment.
 */
export function dropClearedFields(page: PageDefinition, answers: Answers): Answers {
  const kept: Answers = { ...answers };

  for (const field of page.fields) {
    if (field.clearedWhen && triggerHolds(page, field.clearedWhen, answers)) delete kept[field.name];
  }

  return kept;
}

/**
 * Does the trigger field hold one of the condition's values?
 *
 * A checkboxes trigger on the same page is read as a list. Any other trigger must be a single string: an array posted
 * for a radios field is a crafted request the field's own rule refuses, and coercing it here would make a second
 * field required on the strength of an answer that is not an answer.
 */
export function triggerHolds(page: PageDefinition, condition: FieldCondition, answers: Answers): boolean {
  const value = answers[condition.field];
  const isList = page.fields.some((field) => field.name === condition.field && field.type === "checkboxes");

  if (typeof value === "string") return condition.hasValue.includes(value);
  if (isList && Array.isArray(value)) return value.some((item) => condition.hasValue.includes(item));
  return false;
}

function compositeKeys(type: FieldDefinition["type"]) {
  if (type === "address") return ADDRESS_PARTS;
  if (type === "date") return DATE_PARTS;
  return undefined;
}

/** One field of a page, by name. Throws rather than returning undefined so a typo fails loudly. */
export function fieldByName(page: PageDefinition, name: string): FieldDefinition {
  const field = page.fields.find((candidate) => candidate.name === name);
  if (!field) {
    throw new Error(`Page "${page.id}" has no field "${name}"`);
  }
  return field;
}

/**
 * Derive `hasUpload` from the fields, and apply the default `maxLength` for each field's type.
 *
 * Applied by the registry to every page, which is what makes the bound a property of the service
 * rather than of the pages someone remembered to edit. `hasUpload` is derived rather than declared
 * so a definition cannot claim one and carry the other — a form missing its
 * `enctype="multipart/form-data"` posts an empty body with no error at all.
 */
export function withDerivedFields(page: PageDefinition): PageDefinition {
  return {
    ...page,
    hasUpload: page.fields.some((field) => field.type === "multiupload"),
    fields: page.fields.map((field) =>
      field.maxLength === undefined && FIELD_BOUNDS[field.type] !== undefined ? { ...field, maxLength: FIELD_BOUNDS[field.type] } : field
    )
  };
}

/**
 * Merge locale copy into a definition, returning a new page.
 *
 * Called once per request with the resolved `en` or `cy` object, so validation messages and
 * rendered labels are in the same language without the definition being duplicated per locale.
 * Copy for an unknown field name throws: a renamed field must not silently lose its label.
 */
export function localisePage(page: PageDefinition, copy: PageCopy): PageDefinition {
  for (const name of Object.keys(copy.fields ?? {})) {
    fieldByName(page, name);
  }

  return {
    ...page,
    title: copy.title,
    fields: page.fields.map((field) => {
      const fieldCopy = copy.fields?.[field.name];
      if (!fieldCopy) return field;
      const { options: optionCopy, ...rest } = fieldCopy;
      return {
        ...field,
        ...rest,
        options: field.options?.map((option) => ({ ...option, ...optionCopy?.[option.value] }))
      };
    })
  };
}

/**
 * `select` is for an answer drawn from a managed list too long for radios — the country register.
 * It is the no-JavaScript baseline of the GOV.UK accessible autocomplete, not a shortcut past the
 * "select as a last resort" guidance: 200 radios is not a usable alternative.
 */
export type FieldType = "radios" | "checkboxes" | "select" | "text" | "textarea" | "email" | "number" | "tel" | "date" | "address" | "multiupload";

export interface FieldOption {
  /** Submitted value. Part of the spec, so not free to reword — unlike `text` and `hint`. */
  value: string;
  /** Visible label. Supplied by `localisePage`. */
  text?: string;
  /** Optional hint under the label. Supplied by `localisePage`. */
  hint?: string;
  /**
   * An answer that cannot be given with any other, such as "No, there is nothing else". Rendered with GOV.UK's
   * exclusive behaviour, which is only a hint: the validator refuses it alongside another value.
   */
  exclusive?: boolean;
}

export interface FieldDefinition {
  /** Spec field name, e.g. `ajnewname_text_1`. */
  name: string;
  type: FieldType;
  required: boolean;
  /** For radios and checkboxes — the values the field accepts. Anything else is rejected. */
  options?: FieldOption[];
  /** Longest permitted value. Defaulted from `FIELD_BOUNDS` by `withDerivedFields`. */
  maxLength?: number;
  /** Numeric upper bound, e.g. the minor age cap of 17. */
  max?: number;
  /** Width modifier suffix, e.g. "10" → `govuk-input--width-10`. */
  widthClass?: string;
  /** `autocomplete` attribute — set for tel, email and postcode per GOV.UK guidance. */
  autocomplete?: string;
  /**
   * For `date` fields: must the date be in the past? Defaults to true.
   *
   * Every date this service collects today is a date of birth, but hard-coding that in the
   * validator would silently reject a legitimate forward-looking date on some later page.
   */
  mustBePast?: boolean;
  /**
   * For `date` fields: the subject must be younger than this many years on today's Europe/London date.
   * Set on the minor's date of birth (18), which is how the journey decides it is a minor's.
   */
  youngerThanYears?: number;
  /**
   * Makes this field required only when another field holds one of the listed values.
   *
   * Exists for `/ajnationalityact`: the captured service pairs "None of the above apply" with an
   * optional free-text box, so an applicant can select it, type nothing, and submit an application
   * with no citizenship section at all. Fidelity to the spec stops at data integrity.
   */
  requiredWhen?: FieldCondition;
  /**
   * Saves this field as `null` when another field holds one of the listed values, whatever was posted for it.
   * See `dropClearedFields`.
   */
  clearedWhen?: FieldCondition;
  /**
   * For `textarea` fields: count a CRLF or a lone CR as one character, as `deed-poll-api` does. On unless set to
   * false, so a browser's CRLF line breaks never make this service refuse what the api accepts or accept what it refuses.
   */
  lineBreaksCountOnce?: boolean;
  /** Visible label for a single input. Supplied by `localisePage`. */
  label?: string;
  /** Fieldset legend for radios, checkboxes and composites. Supplied by `localisePage`. */
  legend?: string;
  /** True when this field's label or legend is the page's h1. Supplied by `localisePage`. */
  legendIsPageHeading?: boolean;
  /** Hint text. Supplied by `localisePage`. */
  hint?: string;
  /** Text of the divider rendered before an exclusive option, e.g. "or". Supplied by `localisePage`. */
  divider?: string;
  /**
   * Text of a `select`'s empty leading option, e.g. "Select a country". Supplied by `localisePage`.
   *
   * A select must not open on a real answer: the first country alphabetically would otherwise be
   * pre-selected, and an applicant who skips the question submits "Afghanistan" without choosing it.
   */
  defaultOption?: string;
  /** Message shown when the field is missing or unusable. Supplied by `localisePage`. */
  errorMessage?: string;
  /**
   * Messages for the rules beyond presence — length, format, a date that is not a real date.
   * Supplied by `localisePage`, so they are in the applicant's language.
   */
  errors?: FieldErrorCopy;
  /**
   * Labels for a composite's parts, keyed by part key (`postcode`, `day`). Supplied by
   * `localisePage` — they label the inputs and name the parts in error messages.
   */
  partLabels?: Record<string, string>;
}

/** A condition on another field's answer, read by `triggerHolds`. */
export interface FieldCondition {
  field: string;
  hasValue: string[];
}

export interface PageDefinition {
  /** Stable identity, used by the registry and the visited trail. Independent of the URL. */
  id: string;
  /** URL path, e.g. `/ajnewname`. Taken verbatim from the spec slug. */
  path: string;
  fields: FieldDefinition[];
  /**
   * Where to go next, given every answer gathered so far. Returns a URL path.
   *
   * A path rather than a page id so a branch can point at a page that is not yet built — the
   * journey is delivered in slices and a half-built registry must not throw mid-submission.
   */
  next: (answers: Answers) => string;
  /**
   * Fallback back-link target when the applicant has no visited trail — a deep link, or the first
   * page of the service, whose back link leaves for the GOV.UK guidance page. `null` means none.
   */
  backLink: string | null;
  /** Page title and h1. Supplied by `localisePage`. */
  title?: string;
  /** Derived by `withDerivedFields` — true when the page needs `enctype="multipart/form-data"`. */
  hasUpload?: boolean;
}

export interface FieldCopy {
  label?: string;
  legend?: string;
  legendIsPageHeading?: boolean;
  hint?: string;
  /** Text of the divider before an exclusive option. */
  divider?: string;
  /** Text of a `select`'s empty leading option. */
  defaultOption?: string;
  errorMessage?: string;
  /** Messages for the rules beyond presence. */
  errors?: FieldErrorCopy;
  /** Option text and hints, keyed by the option's submitted value. */
  options?: Record<string, { text?: string; hint?: string }>;
  /** Labels for a composite's parts, keyed by part key (`postcode`, `day`). */
  partLabels?: Record<string, string>;
}

/**
 * Everything a field's validation says beyond "you have not answered this".
 *
 * Written per field in the page's `en`/`cy` copy rather than assembled in the validator, because the
 * assembled form cannot be translated and cannot be made to read as a sentence. Composing
 * `` `${legend} ${problem}` `` produced "What is your date of birth? must include a real day" in
 * English and the same English clause bolted onto a Welsh question in Welsh. Every field that carries
 * a rule beyond presence must carry the copy for it; the derived fallbacks in `page-validation.ts`
 * exist so a half-written page fails visibly rather than silently accepting anything.
 */
export interface FieldErrorCopy {
  /** Longer than `maxLength`. */
  tooLong?: string;
  /** The wrong shape — an email that is not an email, a `number` field that is not digits. */
  format?: string;
  /** Above the field's numeric `max`. */
  tooHigh?: string;
  /** An exclusive option posted with another. */
  exclusive?: string;
  /** What is wrong with a `date`, per problem. */
  date?: DateErrorCopy;
  /** What is wrong with an `address`. */
  address?: AddressErrorCopy;
}

/** One message per thing that can be wrong with a date. */
export interface DateErrorCopy {
  day: string;
  month: string;
  year: string;
  /** A day, month and year that are each plausible but do not name a real calendar date. */
  invalid: string;
  /** A date that must be in the past but is not. */
  future: string;
  /** A date of birth making the subject `youngerThanYears` or older today. */
  tooOld?: string;
}

export interface AddressErrorCopy {
  /**
   * Some, but not all, of the required parts left blank. Receives the missing parts' names, already
   * joined — a function because Welsh does not put the list where English does.
   */
  missingParts: (parts: string) => string;
  /** One part over its length. Receives the part's name and its limit. */
  partTooLong: (part: string, max: number) => string;
  /** A UK address whose postcode is not a UK postcode. */
  postcode: string;
}

export interface PageCopy {
  title: string;
  fields?: Record<string, FieldCopy>;
}
