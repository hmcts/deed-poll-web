/**
 * The paths of the payment leg, which several routes have to agree on.
 *
 * The captured service ends at check-answers — `journey-map.md` records no card page and no confirmation —
 * so none of these slugs is a spec slug and none earns a parity row. They follow the GOV.UK Pay pattern
 * through `deed-poll-api`: start a payment, hand over to the card page, come back, ask what happened, and
 * submit only once the api says the payment succeeded (`docs/plans/completed/20261210-govuk-pay-cutover.md`).
 *
 * `FEE_PATH` is the one the journey engine already knows; it is re-exported here so the payment leg reads
 * as one set. It is the "Try again" target that starts a new payment.
 */
export { FEE_PATH } from "@hmcts/deed-poll-journey";

/**
 * Where the card page sends the citizen back to, as `/payment-return/{draftId}` (`paymentReturnPath`): the api's
 * own configuration appends the id. The bare path is a dispatcher to the session's own return path, and is what
 * a page links to when it has no draft id to hand.
 */
export const PAYMENT_RETURN_PATH = "/payment-return";

/** The holding page for a payment whose outcome nobody knows yet. Its "Check again" is the draft's return path. */
export const PAYMENT_PENDING_PATH = "/payment-pending";

/** The retry page: no payment was taken, and its "Try again" posts to `FEE_PATH` to start another on the same draft. */
export const PAYMENT_FAILED_PATH = "/payment-failed";

/** The api cannot take a payment, or submit one, at the moment. The answers are saved in the draft. */
export const PAYMENT_UNAVAILABLE_PATH = "/payment-unavailable";

/** A paid draft the api will not submit. None of its causes should be reachable through the pages. */
export const PAYMENT_PROBLEM_PATH = "/payment-problem";

/** A paid return the submit path refused because the journey holds evidence the api has not stored. Nothing was sent. */
export const APPLICATION_NOT_SENT_PATH = "/application-not-sent";

/** Reached only once the api has submitted the application and allocated its reference. */
export const CONFIRMATION_PATH = "/confirmation";

/** The return path for one draft. The id is a lookup key only: the api scopes every read to the citizen. */
export function paymentReturnPath(draftId: string): string {
  return `${PAYMENT_RETURN_PATH}/${encodeURIComponent(draftId)}`;
}
