/**
 * Server-side validation for a page, driven by its PageDefinition.
 *
 * Deliberately server-side and independent of `class-validator`: these are page-shaped
 * rules producing GOV.UK error-summary output, not DTO shape guards. The captured service
 * validates on the server too — its Continue button carries `formnovalidate`, so browser
 * validation is switched off on purpose and the server is the only gate.
 *
 * Harness contract (I-req-*): a page with required fields must NOT redirect on an empty
 * POST; it must re-render 200 with a `govuk-error-summary`.
 */
import {
  ADDRESS_FOLD_CONTENT_LIMIT,
  foldAddressLineTwo,
  ADDRESS_FOLD_LIMIT,
} from '../submission/answer-mapping';

import { Answers } from './journey-session';
import {
  ADDRESS_PARTS,
  DATE_PARTS,
  FieldDefinition,
  PageDefinition,
} from './page-definition';

/** One entry in the GOV.UK error summary. `href` anchors to the offending field. */
export interface ErrorEntry {
  text: string;
  href: string;
}

export interface ValidationResult {
  valid: boolean;
  /** For the error summary, in field order — GOV.UK requires summary order to match the page. */
  errors: ErrorEntry[];
  /** Keyed by field name, for rendering the inline message against each field. */
  fieldErrors: Record<string, string>;
}

function fallbackMessage(field: FieldDefinition): string {
  // Only used if a page definition omits errorMessage. Prefer an explicit, specific
  // message on every field — generic text like "Nationality is required" is the exact
  // failing that made power_app_nest's validator unsuitable for citizen-facing copy.
  const subject = field.legend ?? field.label ?? field.name;
  const verb =
    field.type === 'radios' || field.type === 'checkboxes' ? 'Select' : 'Enter';
  return `${verb} ${subject.charAt(0).toLowerCase()}${subject.slice(1)}`;
}

/**
 * The id of the element an error-summary link must move focus to.
 *
 * These MUST match what the GOV.UK macros actually render, verified against
 * node_modules/govuk-frontend/dist/govuk/components/*&#47;template.njk — a link to a
 * non-existent id is a silent WCAG 2.4.3/3.3.1 failure, because the browser does nothing and
 * a keyboard user is stranded in the summary.
 *
 * radios/checkboxes: template.njk line 21 sets
 *   itemId = idPrefix + ("-" + index if index > 1 else "")
 * so the FIRST item's id is the bare idPrefix. An earlier version of this function guessed
 * `-item-1`, which never exists.
 *
 * date-input: the macro renders id="{{ params.id }}" on the wrapper and `${id}-day` on the
 * day input, so the day field is the correct focus target.
 */
/** Is this answer a composite parts object? */
function isParts(v: unknown): v is Record<string, string> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function lower(s: string): string {
  return `${s.charAt(0).toLowerCase()}${s.slice(1)}`;
}

/** "Address line 2 (optional)" -> "Address line 2", for use inside an error sentence. */
function stripOptional(s: string): string {
  return s.replace(/\s*\(optional\)\s*$/i, '');
}

/**
 * A `number` answer as the integer it will be stored as, or null when it is not one.
 *
 * The single place a number answer is interpreted, so the "is it a number?" and "is it over the
 * cap?" checks cannot disagree about what the value IS. They did: the numeric check stripped
 * whitespace before testing (`/^\d+$/.test(v.replace(/\s/g,''))`) so `"2 5"` looked like a number,
 * while the cap compared `Number("2 5")` — `NaN` — against 17, and `NaN > 17` is false. Both passed,
 * and Prisma wrote the `NaN` as NULL: a case filed as Minor with no age recorded to contradict it.
 * It also fired on the plausible typo `"1 0"`. Found in the Phase 3 re-review (RERUN-2).
 *
 * Internal whitespace is REJECTED rather than stripped. Stripping would read `"1 8"` as eighteen and
 * refuse it for being over the cap, which decides on the applicant's behalf that they meant a number
 * they did not type. Surrounding whitespace never reaches here — `readPostedAnswers()` trims it — but
 * the regex tolerates it anyway so this function's answer does not depend on that.
 *
 * The regex tests the WHOLE string, which is what makes it and `Number()` agree; that is the same
 * shape `validateDateParts()` already uses for day/month/year, and it is why the date branch never
 * had this defect.
 */
function parseWholeNumber(value: string): number | null {
  if (!/^\s*\d+\s*$/.test(value)) return null;
  const n = Number(value.trim());
  return Number.isInteger(n) ? n : null;
}

/**
 * Validate a date composite. Returns a message fragment, or null when the date is usable.
 *
 * Deliberately does NOT cross-check against the separate age field. The captured service asks
 * for both an age in years and a date of birth and never reconciles them — a genuine spec gap,
 * reproduced here and recorded in DECISIONS.md rather than silently improved.
 *
 * `mustBePast` comes from the field, defaulting true. Every date collected today is a date of
 * birth, but hard-coding that would silently reject a future date on some later page.
 */
function validateDateParts(
  parts: Record<string, string>,
  mustBePast: boolean,
): string | null {
  const raw = {
    day: parts['day'] ?? '',
    month: parts['month'] ?? '',
    year: parts['year'] ?? '',
  };

  if (!/^\d{1,2}$/.test(raw.day)) return 'must include a real day';
  if (!/^\d{1,2}$/.test(raw.month)) return 'must include a real month';
  if (!/^\d{4}$/.test(raw.year)) return 'must include a real year';

  const day = Number(raw.day);
  const month = Number(raw.month);
  const year = Number(raw.year);

  if (month < 1 || month > 12) return 'must include a real month';
  if (day < 1 || day > 31) return 'must include a real day';

  // Round-tripping through Date catches impossible calendar dates such as 31 February:
  // the constructor rolls them over, so the components come back changed.
  const d = new Date(year, month - 1, day);
  if (
    d.getFullYear() !== year ||
    d.getMonth() !== month - 1 ||
    d.getDate() !== day
  ) {
    return 'must be a real date';
  }

  if (mustBePast && d.getTime() > Date.now()) return 'must be in the past';

  return null;
}

function anchorFor(field: FieldDefinition): string {
  if (field.type === 'radios' || field.type === 'checkboxes') {
    // First option carries the bare idPrefix — no numeric suffix.
    return `#${field.name}`;
  }
  if (field.type === 'date') return `#${field.name}-day`;
  if (field.type === 'address') return `#${field.name}-address_line_one`;
  return `#${field.name}`;
}

export function validatePage(
  page: PageDefinition,
  answers: Answers,
  /**
   * Files already held per field, so a required upload can be satisfied by an earlier request.
   *
   * Uploads accumulate across requests — the applicant adds files one at a time — so unlike
   * every other field type, "did they answer this?" cannot be decided from the current POST
   * alone. Without this a Continue press after uploading would report "Select a file to upload"
   * for files the service is already holding.
   */
  heldUploads: Record<string, number> = {},
): ValidationResult {
  const errors: ErrorEntry[] = [];
  const fieldErrors: Record<string, string> = {};

  const fail = (field: FieldDefinition, message: string): void => {
    // First error per field only: GOV.UK shows one message per field, not a stack.
    if (fieldErrors[field.name]) return;
    fieldErrors[field.name] = message;
    errors.push({ text: message, href: anchorFor(field) });
  };

  for (const field of page.fields) {
    const raw = answers[field.name];

    // A conditionally-required field is required for this submission when its trigger matches.
    const triggered = field.requiredWhen
      ? field.requiredWhen.hasValue.includes(
          String(answers[field.requiredWhen.field] ?? ''),
        )
      : false;
    const effectivelyRequired = field.required || triggered;

    // ---- Uploads are satisfied by held files -----------------------------------------
    if (field.type === 'multiupload') {
      if (effectivelyRequired && (heldUploads[field.name] ?? 0) === 0) {
        fail(field, field.errorMessage ?? 'Select a file to upload');
      }
      continue;
    }

    // ---- Composites (address, date) validate PER PART -------------------------------
    // An address is not "present or absent": a postcode can be missing while the town is
    // given. Treating the object as one scalar would accept an address with no postcode.
    if (field.type === 'address' || field.type === 'date') {
      const parts = isParts(raw) ? raw : {};
      const spec =
        field.type === 'address'
          ? ADDRESS_PARTS.map((p) => ({ key: p.key, label: p.label, required: p.required }))
          : DATE_PARTS.map((p) => ({ key: p.key, label: p.label, required: true }));

      const missing = spec.filter(
        (p) => p.required && !(parts[p.key] ?? '').trim(),
      );
      // Only required when the whole field is required, or when the applicant has begun
      // filling it in — a partly-completed optional address is still an error.
      const started = Object.values(parts).some((v) => v.trim() !== '');
      if (missing.length > 0 && (effectivelyRequired || started)) {
        const subject = field.legend ?? field.label ?? field.name;
        const message =
          missing.length === spec.filter((p) => p.required).length
            ? (field.errorMessage ?? `Enter ${lower(subject)}`)
            : `Enter ${missing.map((p) => lower(stripOptional(p.label))).join(', ')}`;
        fail(field, message);
        continue;
      }

      // CONTENT rules for composites. An earlier version `continue`d straight after the
      // presence check, so every rule the scalar path applies — length, numeric, range — was
      // skipped: address lines were unbounded all the way into Postgres, and a date of
      // 99/99/99999 was accepted. Found in adversarial review of Phase 1.
      if (field.type === 'address') {
        const tooLong = ADDRESS_PARTS.filter(
          (p) => (parts[p.key] ?? '').length > p.maxLength,
        );
        if (tooLong.length > 0) {
          const p = tooLong[0] as (typeof ADDRESS_PARTS)[number];
          fail(
            field,
            `${stripOptional(p.label)} must be ${p.maxLength} characters or fewer`,
          );
          continue;
        }

        // Line 2 and county share ONE column, so their COMBINED length is a rule of its own.
        // Both parts can be individually valid and still overflow: 100 + ', ' + 100 = 202
        // characters into `parentAddress2 VarChar(100)`, which failed at submission with an
        // unrecoverable 500 (RERUN-3). Checked here, on the page the applicant can still fix,
        // and against the very string the mapper builds — see foldAddressLineTwo().
        //
        // Only when county is present: line 2 alone is already bounded by its own part limit, and
        // an applicant who has not entered a county must never see a message about one.
        const county = (parts['county'] ?? '').trim();
        if (county) {
          const folded = foldAddressLineTwo(
            (parts['address_line_two'] ?? '').trim() || null,
            county,
          );
          if ((folded?.length ?? 0) > ADDRESS_FOLD_LIMIT) {
            // Names both fields, because either can be shortened and the applicant cannot tell
            // from a single-field message that the two are stored together.
            fail(
              field,
              `Address line 2 and county must be ${ADDRESS_FOLD_CONTENT_LIMIT} characters or fewer in total`,
            );
          }
        }
        continue;
      }

      // Date: reject non-numeric parts, out-of-range values, impossible calendar dates and
      // (for a date of birth) the future. The spec records this field as "required, date";
      // accepting day=99 is not fidelity, it is a missing rule.
      const dateError = validateDateParts(parts, field.mustBePast ?? true);
      if (dateError) fail(field, `${field.legend ?? field.name} ${dateError}`);
      continue;
    }

    const present =
      raw !== undefined &&
      (Array.isArray(raw) ? raw.length > 0 : String(raw).trim() !== '');

    if (!present) {
      if (effectivelyRequired) {
        fail(field, field.errorMessage ?? fallbackMessage(field));
      }
      continue;
    }

    const value: string[] = Array.isArray(raw) ? raw : [String(raw)];

    // A single-value field must not receive multiple values. Posting
    // `answers[journeytype_radios_1]=Minor&answers[journeytype_radios_1]=Adult` produced an
    // array, which `next()` then compared against a string — falling through to the wrong
    // branch and routing a MINOR into the ADULT journey. Caught in adversarial review of
    // Phase 0.
    //
    // Rejecting is right rather than picking the first or last value: which one the sender
    // meant is unknowable, and a wrong guess silently changes the applicant's journey.
    // date/address/multiupload are not listed: each returns above, so none reach here.
    const acceptsMultiple = field.type === 'checkboxes';
    if (!acceptsMultiple && value.length > 1) {
      fail(field, field.errorMessage ?? fallbackMessage(field));
      continue;
    }

    // An answer outside the offered options means a tampered or stale form. Reject rather
    // than storing it — otherwise an arbitrary string reaches the database at submission.
    if (field.options && field.options.length > 0) {
      const allowed = new Set(field.options.map((o) => o.value));
      const unknown = value.filter((v) => !allowed.has(v));
      if (unknown.length > 0) {
        fail(field, field.errorMessage ?? fallbackMessage(field));
        continue;
      }
    }

    if (field.maxLength !== undefined) {
      const tooLong = value.find((v) => v.length > (field.maxLength as number));
      if (tooLong !== undefined) {
        fail(
          field,
          `${field.label ?? field.legend ?? field.name} must be ${field.maxLength} characters or fewer`,
        );
        continue;
      }
    }

    if (field.type === 'number' || field.type === 'tel') {
      // `tel` is deliberately NOT numeric-validated — spec defect D1: the captured service
      // applies a numeric rule to a phone field, which rejects the leading '+', spaces and
      // parentheses people routinely type.
      if (field.type === 'number') {
        // Parsed ONCE, and the cap below reads the parsed value. Two independent readings of the
        // same characters is what let "2 5" through both checks (RERUN-2).
        const parsed = value.map((v) => parseWholeNumber(v));
        if (parsed.some((n) => n === null)) {
          fail(field, `${field.label ?? field.name} must be a number`);
          continue;
        }
        if (field.max !== undefined) {
          const over = parsed.find((n) => (n as number) > (field.max as number));
          if (over !== undefined) {
            fail(
              field,
              `${field.label ?? field.name} must be ${field.max} or lower`,
            );
            continue;
          }
        }
      }
    }

    if (field.type === 'email') {
      // Intentionally permissive: GOV.UK guidance is to check for a plausible shape, not to
      // enforce RFC 5322, which rejects valid addresses.
      const bad = value.find((v) => !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(v));
      if (bad !== undefined) {
        fail(
          field,
          'Enter an email address in the correct format, like name@example.com',
        );
        continue;
      }
    }
  }

  return { valid: errors.length === 0, errors, fieldErrors };
}
