/**
 * Which page each payment outcome belongs on, for every page that is not the return route.
 *
 * One table, because every page that states a payment outcome needs the mapping and none of them may disagree.
 * A `Record<PaymentOutcome, string>` rather than a switch, so adding an outcome fails to compile until it has
 * somewhere to go.
 *
 * `paid` and `no-application` go to the return route rather than to a page: only the return route submits, and a
 * session that holds a draft id the payment routes answer 404 for may be holding an application already submitted,
 * whose reference the return route reads back through the submit replay.
 */
import { CHECK_ANSWERS_PATH } from "@hmcts/deed-poll-journey";
import { PAYMENT_FAILED_PATH, PAYMENT_PENDING_PATH, PAYMENT_RETURN_PATH } from "./payment-paths.js";
import type { PaymentOutcome } from "./payment-status.js";

const DESTINATIONS: Record<PaymentOutcome, string> = {
  paid: PAYMENT_RETURN_PATH,
  "not-paid": PAYMENT_FAILED_PATH,
  checking: PAYMENT_PENDING_PATH,
  "no-payment": CHECK_ANSWERS_PATH,
  "no-application": PAYMENT_RETURN_PATH
};

export function pageForOutcome(outcome: PaymentOutcome): string {
  return DESTINATIONS[outcome];
}
