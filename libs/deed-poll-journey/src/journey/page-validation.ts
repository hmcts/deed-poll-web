/**
 * Server-side validation for a page, driven by its `PageDefinition` and expressed as zod.
 *
 * Validation is server-side only. The captured service's Continue button carries `formnovalidate`,
 * so browser validation is switched off on purpose and the server is the only gate — and the
 * conformance harness asserts it: a page with required fields must NOT redirect on an empty POST,
 * it must re-render 200 with a `govuk-error-summary` whose entries link to the offending fields.
 *
 * Messages come from the page's localised copy (`FieldDefinition.errorMessage`), so they are in the
 * applicant's language. The derived fallbacks below exist so a half-written page fails visibly
 * rather than silently accepting anything; they are not fit for citizen-facing copy.
 */
import { z } from "zod";
import { type Answers, type AnswerValue, isParts } from "./answer-store.js";
import { ADDRESS_PARTS, type FieldDefinition, type PageDefinition } from "./page-definition.js";

/** Permissive by design: GOV.UK guidance is to check for a plausible shape, not RFC 5322. */
const EMAIL_SHAPE = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

const DIGITS_ONLY = /^\d+$/;

/** Shape of a UK postcode, deliberately not the full BS 7666 rule — see `addressSchema`. */
const UK_POSTCODE = /^[A-Z]{1,2}\d[A-Z\d]?\s*\d[A-Z]{2}$/i;

/**
 * Country names that mean "this is a UK address, so the postcode rule applies".
 *
 * Both languages, because the country part is free text and a Welsh applicant types the Welsh name.
 * A managed country list would remove the guesswork; that is the same open question as the
 * place-of-birth field (NAT-7), so the two should be solved together rather than here.
 */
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
  const required = new Map(page.fields.map((field) => [field.name, isEffectivelyRequired(field, answers)]));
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

/** Is this field required for THIS submission, counting any `requiredWhen` trigger? */
function isEffectivelyRequired(field: FieldDefinition, answers: Answers): boolean {
  if (field.required) return true;
  if (!field.requiredWhen) return false;
  return field.requiredWhen.hasValue.includes(String(answers[field.requiredWhen.field] ?? ""));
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
    const isRequired = required.get(field.name) === true;
    const raw = answers[field.name];

    if (field.type === "multiupload") {
      const held = heldUploads[field.name] ?? 0;
      out[field.name] = held > 0 ? held : isRequired ? 0 : undefined;
      continue;
    }

    if (field.type === "address" || field.type === "date") {
      const parts = isParts(raw) ? raw : undefined;
      const answered = parts !== undefined && Object.keys(parts).length > 0;
      // A partly-completed OPTIONAL composite is still an error, so anything started is validated.
      out[field.name] = answered || isRequired ? (parts ?? {}) : undefined;
      continue;
    }

    if (field.type === "checkboxes") {
      const selected = toList(raw);
      out[field.name] = selected.length > 0 || isRequired ? selected : undefined;
      continue;
    }

    // Scalars. An array reaches the schema unchanged so `z.string()` rejects it — see scalarSchema.
    if (Array.isArray(raw)) {
      out[field.name] = raw;
      continue;
    }
    const value = raw === undefined ? "" : isParts(raw) ? raw : String(raw).trim();
    out[field.name] = value === "" && !isRequired ? undefined : value;
  }

  return out;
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
  const base = z.array(z.string(), { error: missingMessage(field) }).min(1, { error: missingMessage(field) });
  const allowed = allowedValues(field);
  if (!allowed) return base;
  return base.refine((selected) => selected.every((value) => allowed.has(value)), { error: missingMessage(field) });
}

/**
 * Radios, text, email, tel and number.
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
    schema = schema.max(field.maxLength, { error: `${subject(field)} must be ${field.maxLength} characters or fewer` });
  }

  if (field.type === "email") {
    schema = schema.regex(EMAIL_SHAPE, { error: "Enter an email address in the correct format, like name@example.com" });
  }

  if (field.type === "number") {
    // `tel` is deliberately NOT numeric-validated — spec defect D1. The captured service applies a
    // numeric rule to a phone field, rejecting the leading "+", spaces and parentheses people type.
    schema = schema.regex(DIGITS_ONLY, { error: `${subject(field)} must be a number` });
    if (field.max !== undefined) {
      const max = field.max;
      schema = schema.refine((value) => Number(value) <= max, { error: `${subject(field)} must be ${max} or lower` });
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

  return z.record(z.string(), z.string(), { error: missingMessage(field) }).check((ctx) => {
    const parts = ctx.value;
    const missing = requiredParts.filter((part) => (parts[part.key] ?? "").trim() === "");

    if (missing.length === requiredParts.length) {
      ctx.issues.push({ code: "custom", input: parts, message: missingMessage(field) });
      return;
    }
    if (missing.length > 0) {
      ctx.issues.push({ code: "custom", input: parts, message: `Enter ${missing.map((part) => partName(field, part.key)).join(", ")}` });
      return;
    }

    const tooLong = ADDRESS_PARTS.find((part) => (parts[part.key] ?? "").length > part.maxLength);
    if (tooLong) {
      ctx.issues.push({
        code: "custom",
        input: parts,
        message: `${capitalise(partName(field, tooLong.key))} must be ${tooLong.maxLength} characters or fewer`
      });
      return;
    }

    if (UK_COUNTRIES.has(parts.country.trim().toLowerCase()) && !UK_POSTCODE.test(parts.postcode)) {
      ctx.issues.push({ code: "custom", input: parts, message: `Enter a full UK ${partName(field, "postcode")}` });
    }
  });
}

/**
 * A date composite. The spec records these fields as "required, date"; accepting day=99 is not
 * fidelity, it is a missing rule.
 *
 * Deliberately does NOT cross-check against a separate age field. The captured service asks for
 * both an age in years and a date of birth and never reconciles them — a genuine spec gap, carried
 * forward here rather than silently improved.
 */
function dateSchema(field: FieldDefinition): z.ZodType {
  return z.record(z.string(), z.string(), { error: missingMessage(field) }).check((ctx) => {
    const parts = ctx.value;
    if (Object.keys(parts).length === 0) {
      ctx.issues.push({ code: "custom", input: parts, message: missingMessage(field) });
      return;
    }

    const problem = dateProblem(parts, field.mustBePast ?? true);
    if (problem) {
      ctx.issues.push({ code: "custom", input: parts, message: `${subject(field)} ${problem}` });
    }
  });
}

/** A message fragment describing what is wrong with a date, or null when it is usable. */
function dateProblem(parts: Record<string, string>, mustBePast: boolean): string | null {
  const raw = { day: parts.day ?? "", month: parts.month ?? "", year: parts.year ?? "" };

  if (!/^\d{1,2}$/.test(raw.day)) return "must include a real day";
  if (!/^\d{1,2}$/.test(raw.month)) return "must include a real month";
  if (!/^\d{4}$/.test(raw.year)) return "must include a real year";

  const day = Number(raw.day);
  const month = Number(raw.month);
  const year = Number(raw.year);

  if (month < 1 || month > 12) return "must include a real month";
  if (day < 1 || day > 31) return "must include a real day";

  // Round-tripping through Date catches impossible calendar dates such as 31 February: the
  // constructor rolls them over, so the components come back changed.
  const date = new Date(year, month - 1, day);
  if (date.getFullYear() !== year || date.getMonth() !== month - 1 || date.getDate() !== day) {
    return "must be a real date";
  }

  if (mustBePast && date.getTime() > Date.now()) return "must be in the past";

  return null;
}

function allowedValues(field: FieldDefinition): Set<string> | undefined {
  if (!field.options || field.options.length === 0) return undefined;
  return new Set(field.options.map((option) => option.value));
}

/** What the field is called in a sentence, e.g. "Applicant's new surname". */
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
  return lower(field.partLabels?.[key] ?? key.replace(/_/g, " "));
}

function lower(value: string): string {
  return `${value.charAt(0).toLowerCase()}${value.slice(1)}`;
}

function capitalise(value: string): string {
  return `${value.charAt(0).toUpperCase()}${value.slice(1)}`;
}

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
