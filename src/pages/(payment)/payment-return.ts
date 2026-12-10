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
import { getJourney, isSubmitted } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { signedInCitizen } from "../../auth/citizen-session.js";
import { clearPaymentBinding, readPaymentBinding, restoreBoundApplication } from "../../payment/payment-binding.js";
import { pageForOutcome } from "../../payment/payment-destination.js";
import { paymentOutcome } from "../../payment/payment-status.js";

export const GET: RequestHandler = async (req, res) => {
  const state = getJourney(req.session);
  const accessToken = signedInCitizen(req.session)?.accessToken;

  // The session idles out at 24 minutes and a GOV.UK Pay session lasts 90, so an applicant can easily
  // return to a journey that has forgotten what they were paying for. The binding cookie outlives it and
  // is read only here — see `payment-binding.ts` for why it restores the id and the reference and nothing
  // else.
  if (!isSubmitted(state)) {
    const boundApplicationId = readPaymentBinding(req);
    if (boundApplicationId !== null) await restoreBoundApplication(state, boundApplicationId, accessToken);
  }

  const outcome = await paymentOutcome(state, accessToken);

  // Spent once the API says the money is in: there is nothing left for a later visit to resolve, and a
  // binding that outlives its purpose is one more thing sitting in a shared browser. `not-paid` keeps it,
  // because another attempt against the same application is allowed.
  if (outcome === "paid") clearPaymentBinding(res);

  res.redirect(pageForOutcome(outcome));
};
