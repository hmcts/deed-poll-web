/**
 * The paths of the payment leg, which four routes have to agree on.
 *
 * The captured service ends at check-answers — `journey-map.md` records no fee page, no card page and
 * no confirmation — so none of these slugs is a spec slug and none earns a parity row. They are
 * designed here, following the GOV.UK Pay integration pattern: show the fee, hand over to the card
 * page, then come back and ask what happened.
 *
 * `FEE_PATH` is the one the journey engine already knows, because `/check-answers` routes to it on a
 * successful submission; it is re-exported here so the payment leg reads as one set.
 */
export { FEE_PATH } from "@hmcts/deed-poll-journey";

/**
 * Where the card page sends the applicant back to. A dispatcher, not a page: it asks the API what
 * happened and routes accordingly, so nothing about the outcome is carried in the URL.
 */
export const PAYMENT_RETURN_PATH = "/payment-return";

/** The holding page for a payment whose outcome nobody knows yet. */
export const PAYMENT_PENDING_PATH = "/payment-pending";

/** The retry page: no payment was taken, and another attempt can be made on the same application. */
export const PAYMENT_FAILED_PATH = "/payment-failed";

/** Reached only once the API reports the payment succeeded, and it re-asks before rendering. */
export const CONFIRMATION_PATH = "/confirmation";
