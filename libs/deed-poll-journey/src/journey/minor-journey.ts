/**
 * The minor journey's facts: whether this is one, and the minor's age.
 *
 * The age is derived from the date of birth alone (plan `docs/plans/20261214-citizen-minor-journey.md`,
 * decisions 2 and 5). The captured page asks for an age in years and a "16 or 17?" radio as well and
 * never reconciles them; the one that gates a legal step (the minor's own consent letter) was
 * self-declared. deed-poll-api applies the same rule, so both sides must agree on what "today" is and
 * on when a birthday is reached.
 */
import type { Answers } from "./answer-store.js";
import { parseDateParts } from "./citizenship-derivation.js";

/** The `/journeytype` option value. A spec value, not a slug. */
export const MINOR_JOURNEY = "Minor";

const LONDON_DATE = new Intl.DateTimeFormat("en-GB", { timeZone: "Europe/London", year: "numeric", month: "numeric", day: "numeric" });

export function isMinorJourney(answers: Answers): boolean {
  return answers.journeytype_radios_1 === MINOR_JOURNEY;
}

export function minorDateOfBirth(answers: Answers): Date | null {
  return parseDateParts(answers.minorsdateofbirthandstatus_date_1);
}

/**
 * Completed years on `today`. A birthday counts on the day itself, and a 29 February birthday is
 * reached on 1 March in a non-leap year, because `new Date(y, 1, 29)` rolls over to 1 March.
 */
export function ageOn(dateOfBirth: Date, today: Date): number {
  const years = today.getFullYear() - dateOfBirth.getFullYear();
  const birthdayThisYear = new Date(today.getFullYear(), dateOfBirth.getMonth(), dateOfBirth.getDate());
  const startOfToday = new Date(today.getFullYear(), today.getMonth(), today.getDate());

  return startOfToday < birthdayThisYear ? years - 1 : years;
}

/**
 * Today's calendar date in Europe/London, as a local midnight Date.
 *
 * The pod's clock is UTC, so in summer a birthday would otherwise be reached an hour late.
 */
export function londonToday(): Date {
  const parts = Object.fromEntries(LONDON_DATE.formatToParts(new Date()).map((part) => [part.type, part.value]));

  return new Date(Number(parts.year), Number(parts.month) - 1, Number(parts.day));
}

/** Does this minor owe their own consent letter today? False when there is no usable date of birth. */
export function isSixteenOrSeventeen(answers: Answers, today: Date = londonToday()): boolean {
  const dateOfBirth = minorDateOfBirth(answers);
  if (!dateOfBirth) return false;
  const age = ageOn(dateOfBirth, today);

  return age === 16 || age === 17;
}
