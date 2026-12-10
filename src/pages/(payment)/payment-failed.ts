/**
 * `/payment-failed` — no payment was taken, and another attempt can be made on the same draft.
 *
 * Reached when the api says the payment was declined, cancelled or errored at GOV.UK Pay. Pay comes before submit
 * (`docs/plans/completed/20261210-govuk-pay-cutover.md`, decisions 1 and 9), so nothing has been sent and there is no
 * reference to quote: the answers are saved in the draft, and "Try again" posts to `/pay` to start a new payment.
 *
 * ## Unpaid-ness is asked, never assumed
 *
 * Every sentence here asserts that no payment was taken, so the api is asked on every visit and only `not-paid`
 * renders — through the same table `/pay` and `/payment-pending` route with (`../../payment/payment-destination.ts`),
 * so no two of them can disagree about where an outcome belongs. A Back or a bookmark onto this page after the
 * payment succeeded must not tell the citizen it did not.
 */
import { CHECK_ANSWERS_PATH, getJourney } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { signedInCitizen } from "../../auth/citizen-session.js";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { pageForOutcome } from "../../payment/payment-destination.js";
import { FEE_PATH } from "../../payment/payment-paths.js";
import { paymentOutcome } from "../../payment/payment-status.js";

const ID = "payment-failed";

const en = {
  title: "Your payment was not taken",
  body: "You have not been charged. Your answers are saved.",
  tryAgain: "Try again"
};

const cy: typeof en = {
  title: "Ni chymerwyd eich taliad",
  body: "Nid ydych wedi cael eich codi. Mae eich atebion wedi'u cadw.",
  tryAgain: "Rhowch gynnig arall arni"
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = async (req, res) => {
  const copy = localeCopy(COPY, res);
  const state = getJourney(req.session);

  // No draft on this session, so there is no payment to ask about.
  if (!state.applicationId) {
    res.redirect(CHECK_ANSWERS_PATH);
    return;
  }

  const outcome = await paymentOutcome(state, signedInCitizen(req.session)?.accessToken);

  // `checking` leaves for the holding page rather than asserting a payment failed that may yet succeed, and `paid`
  // for the return route, which submits.
  if (outcome !== "not-paid") {
    res.redirect(pageForOutcome(outcome, state.applicationId));
    return;
  }

  res.render(ID, {
    title: copy.title,
    body: copy.body,
    tryAgain: copy.tryAgain,
    tryAgainAction: FEE_PATH
  });
};
