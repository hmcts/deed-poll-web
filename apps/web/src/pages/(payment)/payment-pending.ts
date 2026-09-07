/**
 * `/payment-pending` — the holding page for a payment nobody has an answer for yet.
 *
 * Reached when `GET /applications/{id}/payment` says `created` or `pending`, and also when the API
 * could not be asked at all: an unknown outcome must never be shown as either paid or unpaid
 * (`../../payment/payment-status.ts`).
 *
 * This page does not call the API. The re-check is a refresh back to `/payment-return`, which is the one
 * place the branch is decided, so the applicant either lands here again or leaves for the confirmation
 * or the retry page. Writing the poll here as well would be a second copy of that decision.
 *
 * The wait is finite: after `MAX_PAYMENT_CHECKS` the page stops refreshing and says so, with the manual
 * link still there. Auto-refresh is a compromise for a no-JavaScript service — WCAG 2.2.1 is not
 * engaged, because nothing here is a time limit on the applicant's own input, and the manual link means
 * the page works with the refresh ignored or blocked.
 */
import { CHECK_ANSWERS_PATH, getJourney, isSubmitted } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { PAYMENT_RETURN_PATH } from "../../payment/payment-paths.js";
import { recordPaymentCheck } from "../../payment/payment-status.js";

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
