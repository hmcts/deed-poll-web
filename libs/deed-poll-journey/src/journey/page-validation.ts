/**
 * Server-side validation for a page, driven by its `PageDefinition` and expressed as zod.
 *
 * Validation is server-side only. The captured service's Continue button carries `formnovalidate`,
 * so browser validation is switched off on purpose and the server is the only gate — and the
 * conformance harness asserts it: a page with required fields must NOT redirect on an empty POST,
 * it must re-render 200 with a `govuk-error-summary` whose entries link to the offending fields.
 *
 * Messages come from the page's localised copy — `FieldDefinition.errorMessage` for a missing answer
 * and `FieldDefinition.errors` for every other rule — so they are in the applicant's language. The
 * derived fallbacks below exist so a half-written page fails visibly rather than silently accepting
 * anything; they are not fit for citizen-facing copy, and every rule a real page applies must have
 * copy of its own.
 */
import { z } from "zod";
import { type Answers, type AnswerValue, isParts } from "./answer-store.js";
import { ageOn, londonToday } from "./minor-journey.js";
import { ADDRESS_PARTS, type DateErrorCopy, type FieldDefinition, type PageDefinition, triggerHolds } from "./page-definition.js";

/** Permissive by design: GOV.UK guidance is to check for a plausible shape, not RFC 5322. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+$/;

const DIGITS_ONLY = /^\d+$/;

/** A CRLF or a lone CR, each of which `deed-poll-api` counts as one character. */
const LINE_BREAK = /\r\n?/g;

/** Shape of a UK postcode, deliberately not the full BS 7666 rule — see `addressSchema`. */
const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

/**
 * Country names that mean "this is a UK address, so the postcode rule applies".
 *
 * Both languages, because the country part is free text and a Welsh applicant types the Welsh name.
 * A managed country list would remove the guesswork; that is the same open question as the
 * place-of-birth field (NAT-7), so the two should be solved together rather than here.
 */
/**
 * The English fallback for a date field whose copy carries no `errors.date`.
 *
 * Whole sentences that name no field, rather than a clause appended to the field's legend. The
 * appended form read "What is your date of birth? must include a real day" on the one page in the
 * service that collects a date, because a date input has no `label` — its question is the fieldset
 * legend, and a legend on a GOV.UK question page is a question.
 */
const DERIVED_DATE_MESSAGES: Required<DateErrorCopy> = {
  day: "The date must include a real day",
  month: "The date must include a real month",
  year: "The date must include a real year",
  invalid: "The date must be a real date",
  future: "The date must be in the past",
  tooOld: "The date makes the person too old"
};

const UK_COUNTRIES = new Set([
  "united kingdom",
  "uk",
  "great britain",
  "gb",
  "england",
  "wales",
  "scotland",
  "northern ireland",
  "y deyrnas unedig",
  "lloegr",
  "cymru",
  "yr alban",
  "gogledd iwerddon"
]);

/**
 * Validate a page's answers.
 *
 * `answers` must be the full set the submission will store, not just this page's fields —
 * `requiredWhen` triggers can name a field answered on an earlier page.
 *
 * `heldUploads` is a count of files already held per field. Uploads accumulate across requests, so
 * unlike every other field type "did they answer this?" cannot be decided from one POST alone;
 * without it a Continue press would report "Select a file" for files the service already holds.
 */
export function validatePage(page: PageDefinition, answers: Answers, heldUploads: Record<string, number> = {}): ValidationResult {
  const required = new Map(page.fields.map((field) => [field.name, isEffectivelyRequired(page, field, answers)]));
  const schema = pageSchema(page, required);
  const result = schema.safeParse(normalise(page, answers, required, heldUploads));

  if (result.success) {
    return { valid: true, errors: [], fieldErrors: {} };
  }

  // One message per field, and the summary ordered by the fields' order on the page: GOV.UK
  // requires the error summary to read in the same order as the form.
  const firstPerField = new Map<string, string>();
  for (const issue of result.error.issues) {
    const name = String(issue.path[0] ?? "");
    if (name && !firstPerField.has(name)) firstPerField.set(name, issue.message);
  }

  const errors: ErrorEntry[] = [];
  const fieldErrors: Record<string, ErrorMessage> = {};
  for (const field of page.fields) {
    const text = firstPerField.get(field.name);
    if (!text) continue;
    fieldErrors[field.name] = { text };
    errors.push({ text, href: anchorFor(field) });
  }

  return { valid: false, errors, fieldErrors };
}

/**
 * The id an error-summary link must move focus to.
 *
 * These MUST match what the GOV.UK macros render — a link to a non-existent id is a silent
 * WCAG 2.4.3 failure, because the browser does nothing and a keyboard user is stranded in the
 * summary. The radios and checkboxes templates give the FIRST item the bare id prefix with no
 * numeric suffix; the date-input macro puts the wrapper id on the fieldset and `-day` on the first
 * input.
 */
export function anchorFor(field: FieldDefinition): string {
  if (field.type === "date") return `#${field.name}-day`;
  if (field.type === "address") return `#${field.name}-${ADDRESS_PARTS[0].key}`;
  return `#${field.name}`;
}

/**
 * Does the page ask nothing it requires, given these answers?
 *
 * Such a page — an upload the citizen may skip — has no value to show it was answered, so the route walk and resume
 * count it answered once it has been visited instead; otherwise an optional page left empty would stop the route.
 */
export function isOptionalPage(page: PageDefinition, answers: Answers): boolean {
  return page.fields.length > 0 && page.fields.every((field) => !isEffectivelyRequired(page, field, answers));
}

/**
 * Is this field required for THIS submission, counting any `requiredWhen` trigger? A field its `clearedWhen` has cleared
 * is not: "None" with a reason is refused on the checkboxes, and asking for text the answer also clears contradicts it.
 */
function isEffectivelyRequired(page: PageDefinition, field: FieldDefinition, answers: Answers): boolean {
  if (field.required) return true;
  if (field.clearedWhen && triggerHolds(page, field.clearedWhen, answers)) return false;
  return field.requiredWhen !== undefined && triggerHolds(page, field.requiredWhen, answers);
}

/**
 * Reshape the answers so each field's schema always runs, and so "not answered" is one value per
 * type rather than three.
 *
 * Absent optional fields become `undefined`, which the schema below marks `.optional()`. Absent
 * required fields become the empty value for their type, so the field's own required message
 * fires instead of zod's generic "invalid input" for a missing key. Uploads become a count.
 */
function normalise(page: PageDefinition, answers: Answers, required: Map<string, boolean>, heldUploads: Record<string, number>): Record<string, unknown> {
  const out: Record<string, unknown> = {};

  for (const field of page.fields) {
    out[field.name] = normaliseField(field, answers[field.name], required.get(field.name) === true, heldUploads[field.name] ?? 0);
  }
  return out;
}

function normaliseField(field: FieldDefinition, raw: AnswerValue | undefined, isRequired: boolean, held: number): unknown {
  switch (field.type) {
    case "multiupload":
      if (held > 0) return held;
      return isRequired ? 0 : undefined;
    case "address":
    case "date":
      return normaliseComposite(raw, isRequired);
    case "checkboxes": {
      const selected = toList(raw);
      return selected.length > 0 || isRequired ? selected : undefined;
    }
    default: {
      // Keep non-scalar answers intact so the string schema rejects them.
      if (raw !== undefined && typeof raw !== "string") return raw;
      const value = raw?.trim() ?? "";
      return value === "" && !isRequired ? undefined : value;
    }
  }
}

function normaliseComposite(raw: AnswerValue | undefined, isRequired: boolean): Record<string, string> | undefined {
  const parts = isParts(raw) ? raw : undefined;
  const answered = parts !== undefined && Object.keys(parts).length > 0;
  // A partly-completed optional composite still needs validation.
  return answered || isRequired ? (parts ?? {}) : undefined;
}

function toList(raw: AnswerValue | undefined): string[] {
  if (raw === undefined) return [];
  if (Array.isArray(raw)) return raw;
  if (isParts(raw)) return Object.values(raw);
  return [raw];
}

function pageSchema(page: PageDefinition, required: Map<string, boolean>): z.ZodType {
  const shape: Record<string, z.ZodType> = {};
  for (const field of page.fields) {
    const schema = fieldSchema(field);
    shape[field.name] = required.get(field.name) === true ? schema : schema.optional();
  }
  return z.object(shape);
}

function fieldSchema(field: FieldDefinition): z.ZodType {
  switch (field.type) {
    case "multiupload":
      return uploadSchema(field);
    case "address":
      return addressSchema(field);
    case "date":
      return dateSchema(field);
    case "checkboxes":
      return checkboxesSchema(field);
    default:
      return scalarSchema(field);
  }
}

function uploadSchema(field: FieldDefinition): z.ZodType {
  return z.number({ error: missingMessage(field) }).min(1, { error: missingMessage(field) });
}

function checkboxesSchema(field: FieldDefinition): z.ZodType {
  // A box ticked twice is never a browser's post, and deed-poll-api refuses a repeated value at payment start.
  const base = z
    .array(z.string(), { error: missingMessage(field) })
    .min(1, { error: missingMessage(field) })
    .refine((selected) => new Set(selected).size === selected.length, { error: missingMessage(field) });
  const allowed = allowedValues(field);
  if (!allowed) return base;

  const exclusive = new Set(field.options?.filter((option) => option.exclusive).map((option) => option.value));
  return base
    .refine((selected) => selected.every((value) => allowed.has(value)), { error: missingMessage(field) })
    .refine((selected) => selected.length === 1 || !selected.some((value) => exclusive.has(value)), {
      error: field.errors?.exclusive ?? "Select one answer on its own, or untick it"
    });
}

/**
 * Radios, text, textarea, email, tel and number.
 *
 * `z.string()` rejects an array, which is the point: posting
 * `answers[journeytype_radios_1]=Minor&answers[journeytype_radios_1]=Adult` produced an array that
 * `next()` then compared against a string, falling through to the wrong branch and routing a minor
 * into the adult journey. Rejecting is right rather than taking the first or last value — which one
 * the sender meant is unknowable, and a wrong guess silently changes the applicant's journey.
 */
function scalarSchema(field: FieldDefinition): z.ZodType {
  let schema = z.string({ error: missingMessage(field) }).min(1, { error: missingMessage(field) });

  const allowed = allowedValues(field);
  if (allowed) {
    // An answer outside the offered options means a tampered or stale form. Reject rather than
    // storing it, otherwise an arbitrary string reaches the API at submission.
    schema = schema.refine((value) => allowed.has(value), { error: missingMessage(field) });
  }

  if (field.maxLength !== undefined) {
    const max = field.maxLength;
    const tooLong = field.errors?.tooLong ?? `Your answer must be ${max} characters or fewer`;
    schema = countsLineBreakOnce(field)
      ? schema.refine((value) => value.replace(LINE_BREAK, "\n").length <= max, { error: tooLong })
      : schema.max(max, { error: tooLong });
  }

  if (field.type === "email") {
    schema = schema.refine(hasEmailShape, { error: field.errors?.format ?? "Enter an email address in the correct format, like name@example.com" });
  }

  if (field.type === "number") {
    // `tel` is deliberately NOT numeric-validated — spec defect D1. The captured service applies a
    // numeric rule to a phone field, rejecting the leading "+", spaces and parentheses people type.
    schema = schema.regex(DIGITS_ONLY, { error: field.errors?.format ?? "Your answer must be a number" });
    if (field.max !== undefined) {
      const max = field.max;
      schema = schema.refine((value) => Number(value) <= max, { error: field.errors?.tooHigh ?? `Your answer must be ${max} or lower` });
    }
  }

  return schema;
}

/**
 * An address validates PER PART.
 *
 * An address is not "present or absent": a postcode can be missing while the town is given.
 * Treating the object as one scalar accepts an address with no postcode. Length is checked here
 * too — the prototype returned straight after the presence check, so address lines were unbounded.
 *
 * The postcode SHAPE is checked only for a UK country, which is the spec's `postcode: true` rule
 * (`journey-map.md` §4.4) applied without locking out an applicant whose permanent address is
 * abroad. The deed is posted to this address, so refusing an overseas one would be a worse defect
 * than accepting a postcode this validator cannot check.
 */
function addressSchema(field: FieldDefinition): z.ZodType {
  const requiredParts = ADDRESS_PARTS.filter((part) => part.required);
  const copy = field.errors?.address;

  return z.record(z.string(), z.string(), { error: missingMessage(field) }).check((ctx) => {
    const parts = ctx.value;
    const missing = requiredParts.filter((part) => (parts[part.key] ?? "").trim() === "");

    if (missing.length === requiredParts.length) {
      ctx.issues.push({ code: "custom", input: parts, message: missingMessage(field) });
      return;
    }
    if (missing.length > 0) {
      const names = missing.map((part) => partName(field, part.key)).join(", ");
      ctx.issues.push({ code: "custom", input: parts, message: copy ? copy.missingParts(names) : `Enter ${names}` });
      return;
    }

    const tooLong = ADDRESS_PARTS.find((part) => (parts[part.key] ?? "").length > part.maxLength);
    if (tooLong) {
      const name = partName(field, tooLong.key);
      ctx.issues.push({
        code: "custom",
        input: parts,
        message: copy ? copy.partTooLong(name, tooLong.maxLength) : `${capitalise(name)} must be ${tooLong.maxLength} characters or fewer`
      });
      return;
    }

    if (UK_COUNTRIES.has(parts.country.trim().toLowerCase()) && !UK_POSTCODE.test(parts.postcode)) {
      ctx.issues.push({ code: "custom", input: parts, message: copy?.postcode ?? `Enter a full UK ${partName(field, "postcode")}` });
    }
  });
}

/**
 * A date composite. The spec records these fields as "required, date"; accepting day=99 is not
 * fidelity, it is a missing rule.
 *
 * There is no separate age field to cross-check: the captured service asks for an age in years and a
 * date of birth and never reconciles them, so the minor's age is derived from the date alone
 * (`youngerThanYears`) and the age field is not built.
 */
function dateSchema(field: FieldDefinition): z.ZodType {
  return z.record(z.string(), z.string(), { error: missingMessage(field) }).check((ctx) => {
    const parts = ctx.value;
    if (Object.keys(parts).length === 0) {
      ctx.issues.push({ code: "custom", input: parts, message: missingMessage(field) });
      return;
    }

    const problem = dateProblem(parts, field.mustBePast ?? true, field.youngerThanYears);
    if (problem) {
      ctx.issues.push({ code: "custom", input: parts, message: dateMessage(field, problem) });
    }
  });
}

/** `too-old` is optional in the copy, so a page without it falls back rather than rendering nothing. */
function dateMessage(field: FieldDefinition, problem: DateProblem): string {
  const key = problem === "too-old" ? "tooOld" : problem;
  return field.errors?.date?.[key] ?? DERIVED_DATE_MESSAGES[key];
}

/** Which of a date's rules was broken, or null when it is usable. */
function dateProblem(parts: Record<string, string>, mustBePast: boolean, youngerThanYears: number | undefined): DateProblem | null {
  const raw = { day: parts.day ?? "", month: parts.month ?? "", year: parts.year ?? "" };

  if (!/^\d{1,2}$/.test(raw.day)) return "day";
  if (!/^\d{1,2}$/.test(raw.month)) return "month";
  if (!/^\d{4}$/.test(raw.year)) return "year";

  const day = Number(raw.day);
  const month = Number(raw.month);
  const year = Number(raw.year);

  if (month < 1 || month > 12) return "month";
  if (day < 1 || day > 31) return "day";

  // Round-tripping through Date catches impossible calendar dates such as 31 February: the
  // constructor rolls them over, so the components come back changed.
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return "invalid";
  }

  if (youngerThanYears === undefined) {
    return mustBePast && date.getTime() > Date.now() ? "future" : null;
  }

  // The minor's date uses today's Europe/London calendar date for both rules, as the api's age check does: after
  // that date is the future, and today itself is accepted. The adult comparison above is left exactly as it was.
  const today = londonToday();
  if (mustBePast && date.getTime() > today.getTime()) return "future";
  if (ageOn(date, today) >= youngerThanYears) return "too-old";

  return null;
}

function countsLineBreakOnce(field: FieldDefinition): boolean {
  return field.type === "textarea" && field.lineBreaksCountOnce !== false;
}

function allowedValues(field: FieldDefinition): Set<string> | undefined {
  if (!field.options || field.options.length === 0) return undefined;
  return new Set(field.options.map((option) => option.value));
}

/**
 * What the field is called in a sentence, e.g. "Applicant's new surname".
 *
 * Only ever used for a MISSING answer, and only when the field's copy supplies no `errorMessage`.
 * Everything else takes its message from `FieldDefinition.errors`: a legend is a question, and a
 * question does not compose into a sentence.
 */
function subject(field: FieldDefinition): string {
  return field.label ?? field.legend ?? field.name;
}

/**
 * Message for a missing or unusable answer.
 *
 * Prefer an explicit `errorMessage` on every field: generic text like "Nationality is required" is
 * unfit for citizen-facing copy, which is why the derived form names the verb and the subject.
 */
function missingMessage(field: FieldDefinition): string {
  if (field.errorMessage) return field.errorMessage;
  const verb = field.type === "radios" || field.type === "checkboxes" || field.type === "select" ? "Select" : "Enter";
  return `${verb} ${lower(subject(field))}`;
}

/**
 * A composite part's name for use inside an error sentence, e.g. "town or city".
 *
 * Comes from the page's localised copy, so the message is in the applicant's language. The derived
 * fallback ("address line one") is only ever seen on a page whose copy is incomplete.
 */
function partName(field: FieldDefinition, key: string): string {
  return lower(field.partLabels?.[key] ?? key.replaceAll("_", " "));
}

function lower(value: string): string {
  return `${value.charAt(0).toLowerCase()}${value.slice(1)}`;
}

function capitalise(value: string): string {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

function hasEmailShape(value: string): boolean {
  if (!EMAIL_SHAPE.test(value)) return false;
  const domainStart = value.indexOf("@") + 1;
  const dot = value.lastIndexOf(".", value.length - 2);
  return dot > domainStart;
}

/** Which of a date's rules was broken. Keys the per-problem copy in `DateErrorCopy`. */
type DateProblem = "day" | "month" | "year" | "invalid" | "future" | "too-old";

/** One entry in the GOV.UK error summary. `href` anchors to the offending field. */
export interface ErrorEntry {
  text: string;
  href: string;
}

/** The shape `govukInput` and friends expect for `errorMessage`. */
export interface ErrorMessage {
  text: string;
}

export interface ValidationResult {
  valid: boolean;
  /** For the error summary, in the fields' order on the page. */
  errors: ErrorEntry[];
  /** Keyed by field name, for rendering the message against each field. */
  fieldErrors: Record<string, ErrorMessage>;
}
