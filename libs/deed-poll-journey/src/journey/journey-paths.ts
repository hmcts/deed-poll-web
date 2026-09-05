/**
 * The three paths more than one module has to agree on.
 *
 * Every other next-page target is a literal inside the page definition that routes to it, which keeps
 * routing readable next to the question it follows. These three are different: the route walk starts
 * at the first page, a change link returns to the summary, and submission hands over to payment — so
 * a typo in any of them would be a broken journey rather than a broken page.
 */

/** Where the route walk begins, and so what "the applicant has answered nothing" is measured from. */
export const JOURNEY_START_PATH = "/journeytype";

/** The summary a change link returns to, and where the route walk stops. */
export const CHECK_ANSWERS_PATH = "/check-answers";

/** Where a submitted application goes to be paid for — plan 01 task 8 serves it. */
export const FEE_PATH = "/pay";
