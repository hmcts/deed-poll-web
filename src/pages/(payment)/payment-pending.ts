/**
 * `/payment-pending` — the holding page for a payment nobody has an answer for yet.
 *
 * Reached when `GET /applications/{id}/payment` says `created` or `pending`, and also when the API
 * could not be asked at all: an unknown outcome must never be shown as either paid or unpaid
 * (`../../payment/payment-status.ts`).
 *
 * The wait itself is a refresh back to `/payment-return`, which is where a new attempt's outcome is
 * routed from. This page decides nothing of its own: like `/pay`, `/payment-failed` and `/confirmation`
 * it resolves the outcome and reads the destination out of the shared table
 * (`../../payment/payment-destination.ts`), so only `checking` renders and no two of them can disagree
 * about where an outcome belongs. It used to render on the strength of having been redirected here, which
 * meant a Back or a bookmark told an applicant whose payment had since resolved that it was still being
 * checked — and spent one of the finite checks below doing it, so a stale tab could exhaust the wait and
 * settle on "we are still checking" for a payment that was already confirmed.
 *
 * The wait is finite: after `MAX_PAYMENT_CHECKS` the page stops refreshing and says so, with the manual
 * link still there. Auto-refresh is a compromise for a no-JavaScript service — WCAG 2.2.1 is not
 * engaged, because nothing here is a time limit on the applicant's own input, and the manual link means
 * the page works with the refresh ignored or blocked.
 */
import { CHECK_ANSWERS_PATH, getJourney, isSubmitted } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { signedInCitizen } from "../../auth/citizen-session.js";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { pageForOutcome } from "../../payment/payment-destination.js";
import { PAYMENT_RETURN_PATH } from "../../payment/payment-paths.js";
import { paymentOutcome, recordPaymentCheck } from "../../payment/payment-status.js";

const ID = "payment-pending";

/**
 * Long enough that a slow authorisation is usually resolved by the second look, short enough that an
 * applicant is not left wondering whether the page has stopped.
 */
const REFRESH_SECONDS = 5;

const en = {
  title: "We are checking your payment",
  waiting: "This can take a few moments. Do not close this page.",
  autoNote: "This page will check again automatically.",
  stillWaiting:
    "We are still checking your payment. If your payment went through, we will confirm it as soon as the payment service tells us — you do not need to pay again.",
  checkAgain: "Check your payment again"
};

const cy: typeof en = {
  title: "Rydym yn gwirio eich taliad",
  waiting: "Gall hyn gymryd ychydig eiliadau. Peidiwch â chau'r dudalen hon.",
  autoNote: "Bydd y dudalen hon yn gwirio eto yn awtomatig.",
  stillWaiting:
    "Rydym yn dal i wirio eich taliad. Os aeth eich taliad drwyddo, byddwn yn ei gadarnhau cyn gynted ag y bydd y gwasanaeth talu yn dweud wrthym — nid oes angen i chi dalu eto.",
  checkAgain: "Gwiriwch eich taliad eto"
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = async (req, res) => {
  const copy = localeCopy(COPY, res);
  const state = getJourney(req.session);

  // A reference, not a draft id: there is nothing to wait for on an application the API never accepted.
  if (!isSubmitted(state)) {
    res.redirect(CHECK_ANSWERS_PATH);
    return;
  }

  const outcome = await paymentOutcome(state, signedInCitizen(req.session)?.accessToken);

  // Only an unresolved payment is worth waiting for. A check is spent below, so this has to come first:
  // an outcome that has already arrived must not consume part of the allowance for the next attempt.
  if (outcome !== "checking") {
    res.redirect(pageForOutcome(outcome));
    return;
  }

  const keepChecking = recordPaymentCheck(state);

  res.render(ID, {
    title: copy.title,
    body: keepChecking ? copy.waiting : copy.stillWaiting,
    autoNote: keepChecking ? copy.autoNote : null,
    // Null stops the refresh, which is what ends the wait: the page still offers the manual link.
    refreshSeconds: keepChecking ? REFRESH_SECONDS : null,
    checkAgain: copy.checkAgain,
    checkAgainHref: PAYMENT_RETURN_PATH
  });
};
