/**
 * Journey state lives in the session, never the database, until the applicant submits.
 *
 * Why: the captured service resets after 24 minutes idle and stores nothing until
 * submission. Matching that means an abandoned application leaves no partial personal data
 * at rest — which is both the observed behaviour and the better privacy position.
 *
 * Answers are keyed by the SPEC field name (`journeytype_radios_1`), not by a
 * domain-model name. That keeps a page's implementation traceable to its row in
 * journey-map.md, and means the conformance harness and the app agree on identity without
 * a mapping layer. Translation to the Prisma `DeedPoll` shape happens once, at submission.
 */

import { randomUUID } from 'node:crypto';

import { UploadedFileMeta } from './upload-rules';

/**
 * One answered field.
 * - `string` — a single input
 * - `string[]` — checkboxes and multi-file uploads
 * - `Record<string,string>` — a composite (address, date) keyed by part
 *
 * Composites are stored as an OBJECT, not a flattened array. An earlier version flattened
 * them, which lost which value belonged to which part — so per-part validation was
 * impossible and an error re-render could not put a postcode back in the postcode box.
 */
export type AnswerValue = string | string[] | Record<string, string>;

/** All answers gathered so far, keyed by spec field name. */
export type Answers = Record<string, AnswerValue>;

export interface JourneyState {
  /**
   * Identity of THIS application, not of the browser session.
   *
   * One session may legitimately file more than one application — `/ajyourself` offers "I am a
   * legal representative changing a client's name", and a rep filing for two clients from one
   * browser is the ordinary case. So "has this been submitted?" is a question about the journey,
   * and the double-submit latch is keyed on this id rather than on `sessionID`. Keying it on the
   * session discarded the second application and showed the applicant the FIRST one's reference
   * (RERUN-1). See `submission/submit-once.ts`.
   *
   * Optional because sessions and test fixtures created before this field existed have no id.
   * `ensureJourneyId()` assigns one on demand, so no migration is needed and a legacy session
   * still gets a latch.
   */
  id?: string;
  answers: Answers;
  /** Slugs the applicant has completed, for back-link and check-answers ordering. */
  visited: string[];
  /**
   * Uploaded file METADATA, keyed by spec field name. Never the bytes.
   *
   * Kept separate from `answers` because an upload accumulates across requests — the applicant
   * adds files one at a time — whereas every other answer replaces its predecessor. Storing
   * only metadata means an abandoned application leaves no file behind, and matches the
   * captured service, which stores nothing until submission.
   */
  uploads?: Record<string, UploadedFileMeta[]>;
}

// express-session's SessionData is augmented rather than replaced, so `req.session.journey`
// is typed everywhere without casting.
declare module 'express-session' {
  interface SessionData {
    journey?: JourneyState;
    /**
     * Display reference per submitted journey id, e.g. `{ 'a1b2…': 'KBDP2026-00008' }`.
     *
     * This is the LATCH's durable half: it answers "has THIS application been sent?". Keyed by
     * journey id because one session may file several applications and a single field made the
     * second one invisible (RERUN-1) — see `submission/submit-once.ts`. Written only through
     * `recordSubmission()`.
     *
     * Grows by one entry per application sent, which is a handful in the worst real case and
     * expires with the session. It holds references only, no personal data.
     */
    submittedReferences?: Record<string, string>;
    /**
     * Reference to show on the confirmation page, i.e. the most recent one sent.
     *
     * Separate from `submittedReferences` because the two answer different questions: this one is
     * DISPLAY state and gates nothing, while the map is the latch. Conflating them is what made
     * the second application show the first one's reference.
     *
     * Deliberately not passed in the URL: a reference in a query parameter is guessable, so anyone
     * could render a confirmation page for someone else's application.
     */
    lastSubmittedReference?: string;
  }
}

/**
 * A fresh, unidentified journey.
 *
 * No `id` yet: an id is assigned by `ensureJourneyId()` when one is first needed, which is at
 * submission. Minting one here would put a uuid in every session that so much as loads the first
 * page, including crawlers, for no benefit.
 */
export function emptyJourney(): JourneyState {
  return { answers: {}, visited: [], uploads: {} };
}

/**
 * This journey's id, minted on first use.
 *
 * Idempotent, so it can be called on any request without caring whether an earlier one already
 * assigned it. Returns the id rather than mutating in place only, because every caller needs the
 * value and reading `state.id` afterwards invites a `?? ''` that would silently share one latch
 * between all unidentified journeys.
 *
 * The caller must persist the session — this mutates `state` and nothing else.
 */
export function ensureJourneyId(state: JourneyState): string {
  if (!state.id) state.id = randomUUID();
  return state.id;
}

/** Files held for a field. Always an array. */
export function getUploads(
  state: JourneyState | undefined,
  field: string,
): UploadedFileMeta[] {
  return state?.uploads?.[field] ?? [];
}

/** Append accepted files to a field, preserving what is already held. */
export function addUploads(
  state: JourneyState,
  field: string,
  files: readonly UploadedFileMeta[],
): void {
  if (!state.uploads) state.uploads = {};
  state.uploads[field] = [...(state.uploads[field] ?? []), ...files];
}

/** Remove one file by index. Out-of-range is a no-op, never an error. */
export function removeUpload(
  state: JourneyState,
  field: string,
  index: number,
): void {
  const held = state.uploads?.[field];
  if (!held || index < 0 || index >= held.length) return;
  held.splice(index, 1);
}

/**
 * Read a single answer. Returns '' rather than undefined so templates can compare without
 * a null guard — Nunjucks renders undefined as "undefined" in some positions.
 */
export function getAnswer(state: JourneyState | undefined, field: string): string {
  const value = state?.answers[field];
  if (value === undefined) return '';
  if (Array.isArray(value)) return value[0] ?? '';
  if (typeof value === 'object') return '';
  return value;
}

/** Read a composite answer's parts (address, date). Always an object. */
export function getParts(
  state: JourneyState | undefined,
  field: string,
): Record<string, string> {
  const value = state?.answers[field];
  if (value === undefined || typeof value !== 'object' || Array.isArray(value)) {
    return {};
  }
  return value;
}

/** Read a multi-value answer (checkboxes, uploads). Always an array. */
export function getAnswers(
  state: JourneyState | undefined,
  field: string,
): string[] {
  const value = state?.answers[field];
  if (value === undefined) return [];
  if (Array.isArray(value)) return value;
  if (typeof value === 'object') return Object.values(value);
  return [value];
}

export function setAnswer(
  state: JourneyState,
  field: string,
  value: AnswerValue,
): void {
  state.answers[field] = value;
}

export function markVisited(state: JourneyState, slug: string): void {
  if (!state.visited.includes(slug)) state.visited.push(slug);
}

/**
 * Apply a page's posted answers to the state, DELETING the fields the page offered and the
 * applicant left blank.
 *
 * The single writer of answers on the submit path. It replaced `Object.assign(state.answers,
 * posted)`, which could only ever add or overwrite: `readPostedAnswers()` drops empty values, so a
 * cleared field was absent from `posted` and the merge left the OLD value in place. **No code path
 * could delete an answer.** Entering a middle name, going back and submitting the field blank left
 * the middle name stored, rendered in the input and shown on check-answers — a withdrawn name
 * persisting onto a legal name-change record. Reproduced over HTTP in the Phase 3 re-review
 * (RERUN-4); the same route produced a record asserting `Section 1 (1)` while carrying the free text
 * for `None of the above apply`, two contradictory answers both displayed.
 *
 * `fields` is what makes deletion safe: only fields THIS page offered are eligible, so a page can
 * never clear an answer belonging to another page. That matters because the journey branches — an
 * adult route passes through pages a minor route does not — and a blanket "delete everything not in
 * this POST" would wipe the rest of the application.
 *
 * Absence in `posted` means blank, not "not asked". True for these pages because `form-page.njk`
 * renders every field of the page unconditionally, so a submission always carries them. Radios are
 * the one type a browser omits entirely when nothing is selected — harmless here because every
 * radio that routes (`journeytype_radios_1`, `ajyourself_radios_1`, …) is required, so validation
 * rejects the page before this is reached and no stored route answer can be silently dropped.
 *
 * Uploads are untouched: files live in `state.uploads`, not in `answers`, and no page mixes a
 * multiupload field with any other field. Evidence cannot be deleted by clearing text.
 */
export function applyAnswers(
  state: JourneyState,
  posted: Answers,
  fields: readonly string[],
): void {
  for (const field of fields) {
    if (field in posted) {
      state.answers[field] = posted[field] as AnswerValue;
    } else {
      delete state.answers[field];
    }
  }
}

/**
 * Extract spec-named answers from a posted form body.
 *
 * The captured service wraps every field as `answers[fieldname]`, so that envelope is
 * preserved — it keeps the harness, the spec and the HTML in agreement.
 *
 * Express's urlencoded parser runs with `extended: true`, which parses `answers[field]`
 * into a NESTED object (`{ answers: { field: value } }`) rather than a flat key of that
 * literal name. Both shapes are read here, plus a bare `fieldname`, so the function works
 * regardless of parser configuration. Reading only the flat key silently returned no
 * answers at all — every POST failed validation as if the form were empty.
 */
export function readPostedAnswers(
  body: Record<string, unknown>,
  fields: readonly string[],
): Answers {
  const nested =
    typeof body['answers'] === 'object' && body['answers'] !== null
      ? (body['answers'] as Record<string, unknown>)
      : undefined;

  const out: Answers = {};
  for (const field of fields) {
    const raw = nested?.[field] ?? body[`answers[${field}]`] ?? body[field];
    if (raw === undefined || raw === null) continue;
    if (Array.isArray(raw)) {
      const items = raw.map((v) => String(v)).filter((v) => v !== '');
      if (items.length) out[field] = items;
    } else if (typeof raw === 'object') {
      // Composite fields (date, address) arrive as an object of parts, e.g.
      // { day, month, year } or { postcode, city, … }. Keep the KEYS: flattening to an
      // array loses which value belongs to which part, which makes per-part validation
      // impossible and stops an error re-render restoring each input.
      const parts: Record<string, string> = {};
      for (const [k, v] of Object.entries(raw as Record<string, unknown>)) {
        const trimmed = String(v).trim();
        if (trimmed !== '') parts[k] = trimmed;
      }
      if (Object.keys(parts).length) out[field] = parts;
    } else {
      const value = String(raw).trim();
      if (value !== '') out[field] = value;
    }
  }
  return out;
}
