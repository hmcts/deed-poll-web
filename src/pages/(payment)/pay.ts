/**
 * `/pay` — the "Try again" on `/payment-failed`, which starts a new payment on the same draft.
 *
 * POST only (`docs/plans/completed/20261210-govuk-pay-cutover.md`, decision 8). There is no fee page: GOV.UK Pay shows the
 * amount, and check your answers starts the first payment itself. The api replaces only a payment that ended
 * unpaid, so this page asks what the payment is doing before it starts another, and only `not-paid` goes on: a
 * Back or a re-post from a stale tab must not start a second payment for a draft already paid or still being
 * checked. The GET has nothing to show and sends the citizen to check your answers.
 *
 * Renders nothing, so it carries no copy: every answer is a redirect to a page that has its own.
 */
import { CHECK_ANSWERS_PATH, getJourney } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { signedInCitizen } from "../../auth/citizen-session.js";
import { respondToDraftFailure } from "../../journey/draft-failure.js";
import { openDraft, openDraftUploads } from "../../journey/draft-session.js";
import { payForJourney } from "../../payment/pay-for-application.js";
import { pageForOutcome } from "../../payment/payment-destination.js";
import { CONFIRMATION_PATH, PAYMENT_UNAVAILABLE_PATH, paymentReturnPath } from "../../payment/payment-paths.js";
import { paymentOutcome, resetPaymentChecks } from "../../payment/payment-status.js";
import { recordSecurityEvent } from "../../security/security-event.js";

export const GET: RequestHandler = (_req, res) => {
  res.redirect(CHECK_ANSWERS_PATH);
};

// Every redirect is a 303, so the browser follows with a GET and a reload cannot re-post.
export const POST: RequestHandler = async (req, res) => {
  const state = getJourney(req.session);

  if (!state.applicationId) {
    res.redirect(303, CHECK_ANSWERS_PATH);
    return;
  }

  const outcome = await paymentOutcome(state, signedInCitizen(req.session)?.accessToken);
  if (outcome !== "not-paid") {
    res.redirect(303, pageForOutcome(outcome, state.applicationId));
    return;
  }

  // The answers live in the draft, not the session, and the completeness check that guards a payment reads them.
  // Journey pages open the draft through `createJourneyPage`; this page is not one, so it opens it itself.
  const opened = await openDraft(req);
  if (!opened.ok) return respondToDraftFailure(opened.failure, req, res);
  // The gate reads the held files too, and they are the api's list (plan 5b decision 3).
  const loaded = await openDraftUploads(req);
  if (!loaded.ok) return respondToDraftFailure(loaded.failure, req, res);

  const started = await payForJourney(req.session);

  switch (started.status) {
    case "redirect":
      // A new attempt gets the holding page's full allowance of checks back.
      resetPaymentChecks(state);
      recordSecurityEvent({ name: "payment-started", reason: "handed-over" }, req.route?.path);
      res.redirect(303, started.nextUrl);
      return;
    case "already-paid":
      recordSecurityEvent({ name: "payment-started", reason: "already-paid" }, req.route?.path);
      res.redirect(303, paymentReturnPath(started.applicationId));
      return;
    case "submitted":
      res.redirect(303, CONFIRMATION_PATH);
      return;
    case "blocked":
    case "not-found":
      res.redirect(303, CHECK_ANSWERS_PATH);
      return;
    case "unavailable":
    case "failed":
      // A payment that could not be started, for any reason the citizen cannot act on: the answers are saved,
      // and the unavailable page says to try later.
      res.redirect(303, PAYMENT_UNAVAILABLE_PATH);
  }
};
