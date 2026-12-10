/**
 * Which page each payment outcome belongs on, for every page that is not the return route.
 *
 * One table, because every page that states a payment outcome needs the mapping and none of them may disagree.
 * A `Record<PaymentOutcome, …>` rather than a switch, so adding an outcome fails to compile until it has somewhere
 * to go.
 *
 * `paid` and `no-application` go to the draft's own return path rather than to a page: only the return route
 * submits, and a session that holds a draft id the payment routes answer 404 for may be holding an application
 * already submitted, whose reference the return route reads back through the submit replay.
 *
 * `/payment-unavailable` and `/payment-problem` are not here: they are answers about the api, or about a submit,
 * never about a payment's state.
 */
import { CHECK_ANSWERS_PATH } from "@hmcts/deed-poll-journey";
import { PAYMENT_FAILED_PATH, PAYMENT_PENDING_PATH, paymentReturnPath } from "./payment-paths.js";
import type { PaymentOutcome } from "./payment-status.js";

const DESTINATIONS: Record<PaymentOutcome, (draftId: string) => string> = {
  paid: paymentReturnPath,
  "not-paid": () => PAYMENT_FAILED_PATH,
  checking: () => PAYMENT_PENDING_PATH,
  "no-payment": () => CHECK_ANSWERS_PATH,
  "no-application": paymentReturnPath
};

export function pageForOutcome(outcome: PaymentOutcome, draftId: string): string {
  return DESTINATIONS[outcome](draftId);
}
