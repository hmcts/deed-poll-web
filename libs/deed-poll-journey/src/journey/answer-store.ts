/**
 * Journey state lives in the session, never in a database, until the applicant submits.
 *
 * The captured service resets after 24 minutes idle and stores nothing until submission. Matching
 * that means an abandoned application leaves no partial personal data at rest — which is both the
 * observed behaviour and the better privacy position. This app has no database at all: persistence
 * is `deed-poll-api`'s job, reached once, at submission.
 *
 * Answers are keyed by the SPEC field name (`ajnewname_text_1`) rather than by a domain-model
 * name. That keeps a page's implementation traceable to its row in `journey-map.md`, and means the
 * conformance harness and the app agree on identity without a mapping layer.
 *
 * Everything is namespaced under one session key, per `.claude/rules/frontend.md`.
 */

import { randomUUID } from "node:crypto";
import type { Session } from "express-session";
import type { Provenance } from "./citizenship-derivation.js";
import type { HeldFile } from "./uploads.js";

const SESSION_KEY = "deedPollJourney";

/** The journey state on this session, created and attached on first use. */
export function getJourney(session: Session): JourneyState {
  const store = session as JourneySession;
  const existing = store[SESSION_KEY];
  if (existing) return existing;

  const created = emptyJourney();
  store[SESSION_KEY] = created;
  return created;
}

/** The journey on this session if there is one. Unlike `getJourney` it never writes, so it leaves the session unmodified. */
export function findJourney(session: Session): JourneyState | undefined {
  return (session as JourneySession)[SESSION_KEY];
}

/**
 * Forget the journey on this session, so the next page view starts a new application.
 *
 * Needed because a filed application CLOSES every journey page — `createJourneyPage` redirects to
 * `/payment-return` once `isSubmitted` holds — and without a way to clear it the browser was locked to
 * one application until the idle timeout expired. That contradicted this module's own reason for keying
 * the double-submit latch on the journey rather than the session: "one session may legitimately file
 * more than one application". It also left a shared or library machine unusable for the next person.
 *
 * Clearing the journey is not on its own enough to be safe — the session id that held a filed
 * application's reference should not be reused — so the route that calls this destroys the session too.
 */
export function clearJourney(session: Session): void {
  delete (session as JourneySession)[SESSION_KEY];
}

/**
 * Point the journey at another draft, or at none.
 *
 * The payment hand-over marker only ever describes the journey's current draft: it is what lets a timed-out session
 * skip IDAM's end-session on its way back from GOV.UK Pay, so a marker left behind by a replaced or forgotten draft
 * would grant that to a draft it was never issued for (plan `docs/plans/20261213-start-again-stale-session.md`,
 * decision 3). Every change of `applicationId` goes through here for that reason.
 */
export function setApplicationId(state: JourneyState, applicationId: string | undefined): void {
  if (state.applicationId !== applicationId) delete state.paymentHandedOver;
  if (applicationId === undefined) delete state.applicationId;
  else state.applicationId = applicationId;
}

/**
 * A fresh journey, with its identity ALREADY minted.
 *
 * Minted here rather than at submission, because the double-submit latch keys on it and the latch has
 * to see one id across two concurrent requests. Deferring it made the latch a no-op on the very
 * submission it exists to guard: express-session deserialises per request, so two concurrent POSTs each
 * held a journey with no id, each minted a different one, and neither found the other's entry in the
 * map. Minting on creation means the id is written to the store on the FIRST page view and every later
 * request deserialises the same value.
 */
export function emptyJourney(): JourneyState {
  return { id: randomUUID(), answers: {}, visited: [] };
}

/**
 * This journey's id.
 *
 * Identity of the APPLICATION, not of the browser session. One session may legitimately file more
 * than one application — `/ajyourself` offers "I am a legal representative changing a client's
 * name" — so "has this been submitted?" is a question about the journey. Keying the prototype's
 * double-submit latch on the session instead discarded the second application and showed the
 * applicant the first one's reference.
 *
 * `emptyJourney` sets it, so this normally only reads. It still mints, for a journey deserialised from
 * a session that predates that — otherwise a deploy would leave in-flight applications unguarded.
 */
export function ensureJourneyId(state: JourneyState): string {
  state.id ??= randomUUID();
  return state.id;
}

/**
 * Has this journey been FILED at `deed-poll-api`?
 *
 * The REFERENCE, not the draft id: `applicationId` is written when the draft is created, which happens
 * BEFORE submit and survives a submit the API refused, so that a retry can reuse the draft. Reading it
 * as "submitted" told an applicant whose answers the API had rejected that their application had been
 * sent, and offered them a fee page for it. Only a reference is the API's word that an application
 * exists.
 *
 * Both are required so that "this has been filed" and "there is an application id to ask the API about"
 * are the same question. The journey lock and every page of the payment leg branch on this one
 * predicate; a state satisfying one half and not the other would redirect between them forever.
 */
export function isSubmitted(state: JourneyState): state is SubmittedJourney {
  return state.reference !== undefined && state.applicationId !== undefined;
}

/**
 * Read a single answer. Returns "" rather than undefined so templates can compare without a null
 * guard — Nunjucks renders undefined as the string "undefined" in some positions.
 */
export function getAnswer(state: JourneyState | undefined, field: string): string {
  const value = state?.answers[field];
  if (value === undefined) return "";
  if (Array.isArray(value)) return value[0] ?? "";
  if (typeof value === "object") return "";
  return value;
}

/** Is this value a composite parts object rather than a scalar or a list? */
export function isParts(value: unknown): value is Record<string, string> {
  return typeof value === "object" && value !== null && !Array.isArray(value);
}

/**
 * Send the applicant back to `path` after their next successful submission instead of onward.
 *
 * How a check-answers change link works: the applicant edits one answer and returns to the summary
 * rather than being marched through the remaining pages again. The path is a CONSTANT supplied by the
 * page handler, never a value read from the request, so no query string can decide where a POST
 * redirects to.
 */
export function setReturnTo(state: JourneyState, path: string): void {
  state.returnTo = path;
}

/** Read the pending return target and clear it, so it applies to exactly one submission. */
export function takeReturnTo(state: JourneyState): string | undefined {
  const target = state.returnTo;
  clearReturnTo(state);
  return target;
}

/**
 * Forget any pending return target.
 *
 * Called on every ordinary page view, so an applicant who follows a change link and then walks the
 * journey normally is not bounced to the summary by the next page they submit.
 */
export function clearReturnTo(state: JourneyState): void {
  delete state.returnTo;
}

/**
 * Record that a page has been reached, preserving the order pages were first seen in.
 *
 * The trail holds URL paths rather than page ids so a back link can be resolved from the trail
 * alone, without a registry lookup that would return nothing for a page not yet transcribed.
 */
export function markVisited(state: JourneyState, path: string): void {
  if (!state.visited.includes(path)) state.visited.push(path);
}

/**
 * Apply a page's posted answers, DELETING the fields the page offered and the applicant left blank.
 *
 * The single writer of answers. It replaced `Object.assign(state.answers, posted)` in the
 * prototype, which could only ever add or overwrite: `readPostedAnswers` drops empty values, so a
 * cleared field was absent from `posted` and the merge left the old value in place. No code path
 * could delete an answer — entering a middle name, going back and submitting the field blank left
 * the middle name stored and rendered on check-answers, a withdrawn name persisting onto a legal
 * name-change record.
 *
 * `fields` is what makes deletion safe: only fields THIS page offered are eligible, so a page can
 * never clear an answer belonging to another. That matters because the journey branches, and a
 * blanket "delete everything not in this POST" would wipe the rest of the application.
 */
export function applyAnswers(state: JourneyState, posted: Answers, fields: readonly string[]): void {
  for (const field of fields) {
    const value = posted[field];
    if (value === undefined) {
      delete state.answers[field];
    } else {
      state.answers[field] = value;
    }
  }
}

/**
 * Extract spec-named answers from a posted form body, dropping empty values.
 *
 * The captured service wraps every field as `answers[fieldname]`, and the conformance harness
 * posts that envelope, so it is preserved. Express's urlencoded parser runs with
 * `extended: true`, which parses `answers[field]` into a nested object rather than a flat key of
 * that literal name. Both shapes are read, plus a bare `fieldname`, so this works regardless of
 * parser configuration — reading only the flat key silently returned no answers at all, and every
 * POST failed validation as if the form were empty.
 *
 * `body` may be UNDEFINED, not merely empty: Express's urlencoded parser leaves it unset for a
 * request with no `content-type`, which is what a POST carrying no body looks like. Reading
 * `body.answers` off that threw a TypeError, so every journey page answered such a request with a
 * 500 instead of the ordinary "you have not answered this" error page.
 */
export function readPostedAnswers(body: Record<string, unknown> | undefined, fields: readonly string[]): Answers {
  if (!body) return {};
  const nested = isParts(body.answers) ? (body.answers as Record<string, unknown>) : undefined;
  const answers: Answers = {};

  for (const field of fields) {
    const raw = nested?.[field] ?? body[`answers[${field}]`] ?? body[field];
    const value = postedAnswer(raw);
    if (value !== undefined) answers[field] = value;
  }

  return answers;
}

function postedAnswer(raw: unknown): AnswerValue | undefined {
  if (Array.isArray(raw)) {
    const items = raw.map(postedScalar).filter((item) => item !== "");
    return items.length > 0 ? items : undefined;
  }
  if (typeof raw === "object" && raw !== null) {
    const parts: Record<string, string> = {};
    for (const [key, value] of Object.entries(raw)) {
      const trimmed = postedScalar(value);
      if (trimmed !== "") parts[key] = trimmed;
    }
    return Object.keys(parts).length > 0 ? parts : undefined;
  }
  const value = postedScalar(raw);
  return value === "" ? undefined : value;
}

/**
 * `trim()`, and also every leading or trailing character up to U+0020, which is what Java's `String.trim` removes.
 *
 * JavaScript keeps the other C0 controls, so an answer of only U+001C passed as text here and deed-poll-api, trimming it to
 * nothing, refused the draft at payment start as missing an answer the citizen had been told they gave.
 */
function trimLikeTheApi(value: string): string {
  const trimmed = value.trim();
  let start = 0;
  let end = trimmed.length;
  while (start < end && trimmed.charCodeAt(start) <= 0x20) start++;
  while (end > start && trimmed.charCodeAt(end - 1) <= 0x20) end--;
  return trimmed.slice(start, end);
}

function postedScalar(value: unknown): string {
  switch (typeof value) {
    case "string":
    case "number":
    case "boolean":
    case "bigint":
      return trimLikeTheApi(String(value));
    default:
      return "";
  }
}

/**
 * One answered field.
 * - `string` — a single input
 * - `string[]` — checkboxes, and a scalar field posted more than once
 * - `Record<string, string>` — a composite (address, date) keyed by part
 */
export type AnswerValue = string | string[] | Record<string, string>;

/** Every answer gathered so far, keyed by spec field name. */
export type Answers = Record<string, AnswerValue>;

export interface JourneyState {
  /** Identity of this application, minted by `emptyJourney` when the journey starts. */
  id?: string;
  answers: Answers;
  /** URL paths in the order they were first reached, for back links and check-answers ordering. */
  visited: string[];
  /**
   * Where the next successful page submission should return to, set by a check-answers change link.
   *
   * Only ever one of the paths in `./journey-paths.ts` — see `setReturnTo`.
   */
  returnTo?: string;
  /** The application's id at `deed-poll-api`: the draft's, from the first page save, and the filed application's after. */
  applicationId?: string;
  /** Reference returned by `deed-poll-api` once the application has been submitted. */
  reference?: string;
  /**
   * How many times the holding page has waited for a payment whose outcome is still unknown.
   *
   * Counted so the wait is finite. Nothing about whether the application is PAID is kept here — that
   * is asked of the API on every request, because a payment can succeed after the applicant has closed
   * the browser and a locally-remembered "unpaid" would invite a second payment for a completed one.
   */
  paymentChecks?: number;
  /**
   * Which draft this session last sent to GOV.UK Pay's card page, and when (unix seconds).
   *
   * The one piece of evidence that a citizen is mid-payment. A timed-out session may skip IDAM's end-session on its
   * return from Pay only for this draft and only within Pay's window from `at`; any page save opens a draft, so the
   * draft id alone proves nothing, and a draft replaced since must not inherit it (`src/auth/session-lifetime.ts` in
   * the app).
   */
  paymentHandedOver?: { applicationId: string; at: number };
  /**
   * Files held per `multiupload` field. Metadata only — see `HeldFile` in `./uploads.ts`.
   *
   * Not part of `answers` because uploads accumulate across requests rather than being replaced by
   * a POST, so `applyAnswers`' delete-what-was-not-posted rule would discard every held file on the
   * next Continue.
   */
  uploads?: Record<string, HeldFile[]>;
  /**
   * Where the recorded British Nationality Act section came from, from the NAT-5 vocabulary.
   *
   * Stored rather than re-derived at submission so the record says how the section was arrived at,
   * which is the whole point of the criterion: a derived answer that looks identical to one the
   * applicant asserted cannot be audited or corrected.
   */
  citizenship?: { section: string | null; provenance: Provenance };
}

/** A journey `isSubmitted` has accepted: both halves of "filed at the API" are present. */
export type SubmittedJourney = JourneyState & { applicationId: string; reference: string };

export interface JourneySession extends Session {
  [SESSION_KEY]?: JourneyState;
}
