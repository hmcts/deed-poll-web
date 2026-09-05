/**
 * Which page each payment outcome belongs on.
 *
 * One table, because two pages need the mapping and they must not disagree: `/payment-return` routes an
 * arriving applicant, and `/confirmation` sends away anyone whose payment the API does not report as
 * successful. A second copy of the branch is how a confirmation page ends up showing for an unpaid
 * application after only one of the two is updated.
 *
 * A `Record<PaymentOutcome, string>` rather than a switch, so adding an outcome fails to compile until
 * it has somewhere to go.
 */
import { CHECK_ANSWERS_PATH } from "@hmcts/deed-poll-journey";
import { CONFIRMATION_PATH, PAYMENT_FAILED_PATH, PAYMENT_PENDING_PATH } from "./payment-paths.js";
import type { PaymentOutcome } from "./payment-status.js";

const DESTINATIONS: Record<PaymentOutcome, string> = {
  paid: CONFIRMATION_PATH,
  "not-paid": PAYMENT_FAILED_PATH,
  checking: PAYMENT_PENDING_PATH,
  // Nothing has been submitted from this session, so there is no payment to have an outcome. The
  // summary either offers Submit or names the question still owed.
  "no-application": CHECK_ANSWERS_PATH
};

export function pageForOutcome(outcome: PaymentOutcome): string {
  return DESTINATIONS[outcome];
}
