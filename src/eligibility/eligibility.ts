/**
 * The public eligibility check before sign-in (plan `docs/plans/20261201-citizen-sign-in.md`, decision 3).
 *
 * It asks `/ajnationality`'s question, with that page's own options, so the two cannot drift. The answer is the one
 * thing carried across sign-in, and it only ever **prefills** `/ajnationality`: the citizen still posts that page and
 * its own validation still applies. The session it is read from existed before sign-in and may have been planted, so
 * a value is accepted only if it is exactly one of the options, on the way in and again on the way out (Birch, P1-5).
 */
import { NATIONALITY_NONE_OF_THESE, pageForId } from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";

export const NATIONALITY_FIELD = "ajnationality_radios_1";

const SESSION_KEY = "eligibility";

export const NATIONALITY_OPTIONS: readonly string[] = (pageForId("ajnationality").fields.find((field) => field.name === NATIONALITY_FIELD)?.options ?? []).map(
  (option) => option.value
);

export function isNationalityOption(value: unknown): value is string {
  return typeof value === "string" && NATIONALITY_OPTIONS.includes(value);
}

/** Whether this answer is the one that may rule the applicant out. */
export function mayBeIneligible(nationality: string): boolean {
  return nationality === NATIONALITY_NONE_OF_THESE;
}

export function recordEligibility(session: Session, nationality: string): void {
  if (!isNationalityOption(nationality)) return;
  (session as EligibilitySession)[SESSION_KEY] = { nationality };
}

/** The answer, or undefined when there is none or it is not one of the options. */
export function eligibilityNationality(session: Session | undefined): string | undefined {
  const value = (session as EligibilitySession | undefined)?.[SESSION_KEY]?.nationality;
  return isNationalityOption(value) ? value : undefined;
}

/**
 * Forget the answer, so it can never be suggested for another application (Birch's review, finding 6): a
 * representative starting client B's application must not find client A's nationality already selected. Called when
 * the journey starts again, and once `/ajnationality` has been posted.
 */
export function clearEligibility(session: Session): void {
  delete (session as EligibilitySession)[SESSION_KEY];
}

interface EligibilitySession extends Session {
  [SESSION_KEY]?: { nationality?: unknown };
}
