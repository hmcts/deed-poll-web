/**
 * Which page each payment outcome belongs on.
 *
 * One table, because every page that states a payment outcome needs the mapping and none of them may
 * disagree: `/payment-return` routes an arriving applicant, and `/pay`, `/payment-failed`,
 * `/payment-pending` and `/confirmation` each serve exactly one outcome and send every other one here.
 * A second copy of the branch is how a confirmation page ends up showing for an unpaid application — or a
 * "your payment was not completed" page for a paid one — after only some of them are updated.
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
