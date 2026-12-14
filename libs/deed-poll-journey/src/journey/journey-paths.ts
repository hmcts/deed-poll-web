/**
 * The paths more than one module has to agree on.
 *
 * Every other next-page target is a literal inside the page definition that routes to it, which keeps
 * routing readable next to the question it follows. These are different: the route walk starts
 * at the first page, a change link returns to the summary, submission hands over to payment, and two
 * pages offer a way to start over — so a typo in any of them would be a broken journey rather than a
 * broken page.
 */

/** Where the route walk begins, and so what "the applicant has answered nothing" is measured from. */
export const JOURNEY_START_PATH = "/journeytype";

/** The summary a change link returns to, and where the route walk stops. */
export const CHECK_ANSWERS_PATH = "/check-answers";

/** Where a submitted application goes to be paid for — plan 01 task 8 serves it. */
export const FEE_PATH = "/pay";

/**
 * Where "start again" and "make another application" POST to.
 *
 * A POST target, not a link: it destroys the session, and a GET that does that can be fired by an
 * `<img src>` on another site.
 */
export const START_AGAIN_PATH = "/start-again";

/**
 * Where a married minor is sent: a minor who is, or has been, married or in a civil partnership must apply as an adult
 * (`.business_context/MoJ_forms/journey-map.md` §5, "Two conditional inserts and one exit"). Not a registered page, so a
 * route that reaches it is incomplete there and can never reach payment.
 */
export const APPLY_AS_ADULT_PATH = "/apply-as-an-adult";
