/**
 * `/payment-return` — where the card page sends the applicant back to.
 *
 * A dispatcher rather than a page: it renders nothing, so it carries no copy. It asks
 * `GET /applications/{id}/payment` what happened and sends the applicant to the page for that answer.
 *
 * Two properties this shape exists for:
 *
 *   - **The URL decides nothing.** It has no reference, amount or status in it, so there is nothing to
 *     tamper with: an applicant who edits this URL still gets whatever the API says about their payment.
 *   - **The redirect is not assumed to happen.** Nothing is recorded here, so an applicant who closes
 *     the card page and never comes back leaves the application exactly as the API has it — unpaid,
 *     until the API's own callback says otherwise. Coming back later, or reloading this URL a day
 *     later, asks the same question again and gets the current answer.
 */
import { getJourney } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { pageForOutcome } from "../../payment/payment-destination.js";
import { paymentOutcome } from "../../payment/payment-status.js";

export const GET: RequestHandler = async (req, res) => {
  const outcome = await paymentOutcome(getJourney(req.session));

  res.redirect(pageForOutcome(outcome));
};
