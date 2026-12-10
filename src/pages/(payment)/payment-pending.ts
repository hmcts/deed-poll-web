/**
 * `/payment-pending` — the holding page for a payment nobody has an answer for yet.
 *
 * Reached when the api reports a payment GOV.UK Pay has not finished (`created`, `started`, `submitted`,
 * `capturable`, `unknown`), and also when the api could not be asked at all: an unknown outcome must never be shown
 * as either paid or unpaid (`../../payment/payment-status.ts`). Nothing has been submitted yet — only the return
 * route submits, and only on `success` — so the page says so, and tells the citizen not to pay again
 * (`docs/plans/completed/20261210-govuk-pay-cutover.md`, decision 9).
 *
 * The wait itself is a refresh back to the draft's own return path, which is where the outcome is decided and a
 * paid draft submitted. This page decides nothing of its own: like `/pay` and `/payment-failed` it resolves the
 * outcome and reads the destination out of the shared table (`../../payment/payment-destination.ts`), so only
 * `checking` renders. A Back or a bookmark after the payment resolved must not say it is still being checked, nor
 * spend one of the finite checks below doing so.
 *
 * The wait is finite: after `MAX_PAYMENT_CHECKS` the page stops refreshing, with the manual link still there.
 * Auto-refresh is a compromise for a no-JavaScript service — WCAG 2.2.1 is not engaged, because nothing here is a
 * time limit on the citizen's own input, and the manual link means the page works with the refresh ignored or
 * blocked.
 */
import { CHECK_ANSWERS_PATH, getJourney, isSubmitted } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { signedInCitizen } from "../../auth/citizen-session.js";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { pageForOutcome } from "../../payment/payment-destination.js";
import { CONFIRMATION_PATH, paymentReturnPath } from "../../payment/payment-paths.js";
import { paymentOutcome, recordPaymentCheck } from "../../payment/payment-status.js";

const ID = "payment-pending";

/**
 * Long enough that a slow authorisation is usually resolved by the second look, short enough that a citizen is
 * not left wondering whether the page has stopped.
 */
const REFRESH_SECONDS = 5;

const en = {
  title: "We are still checking your payment",
  notSent: "Your application has not been sent yet.",
  doNotPayAgain: "Do not pay again. This usually takes a few minutes.",
  autoNote: "This page will check again automatically.",
  checkAgain: "Check again"
};

const cy: typeof en = {
  title: "Rydym yn dal i wirio eich taliad",
  notSent: "Nid yw eich cais wedi'i anfon eto.",
  doNotPayAgain: "Peidiwch â thalu eto. Fel arfer, mae hyn yn cymryd ychydig funudau.",
  autoNote: "Bydd y dudalen hon yn gwirio eto yn awtomatig.",
  checkAgain: "Gwirio eto"
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = async (req, res) => {
  const copy = localeCopy(COPY, res);
  const state = getJourney(req.session);

  // No draft on this session, so there is no payment to wait for.
  if (!state.applicationId) {
    res.redirect(CHECK_ANSWERS_PATH);
    return;
  }

  // Already sent: the payment routes answer 404 once a draft is submitted, so asking them would hold a citizen who
  // has a reference on "not sent yet" until the checks ran out.
  if (isSubmitted(state)) {
    res.redirect(CONFIRMATION_PATH);
    return;
  }

  const outcome = await paymentOutcome(state, signedInCitizen(req.session)?.accessToken);

  // Only an unresolved payment is worth waiting for. A check is spent below, so this has to come first: an outcome
  // that has already arrived must not consume part of the allowance for the next attempt.
  // `paid` and `no-application` are waited on too: the return route sends a draft here when its submit could not
  // settle, and the payment routes answer 404 (`no-application`) once a submit has committed, so redirecting back
  // would loop between the two without spending a check. The wait is bounded by the checks below.
  if (outcome !== "checking" && outcome !== "paid" && outcome !== "no-application") {
    res.redirect(pageForOutcome(outcome, state.applicationId));
    return;
  }

  const keepChecking = recordPaymentCheck(state);

  res.render(ID, {
    title: copy.title,
    notSent: copy.notSent,
    doNotPayAgain: copy.doNotPayAgain,
    autoNote: keepChecking ? copy.autoNote : null,
    // Null stops the refresh, which is what ends the wait: the page still offers the manual link.
    refreshSeconds: keepChecking ? REFRESH_SECONDS : null,
    checkAgain: copy.checkAgain,
    checkAgainHref: paymentReturnPath(state.applicationId)
  });
};
