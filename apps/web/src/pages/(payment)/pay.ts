/**
 * `/pay` — the fee, and the hand-over to the card page.
 *
 * Not a captured page: the spec ends at check-answers. Designed to the GOV.UK Pay integration pattern
 * instead — show what is owed, then leave for the payment service and come back.
 *
 * The amount comes from `GET /applications/{id}/fee` on every request. Nothing in this repo knows the
 * fee, its code or its version, and nothing caches the amount: the Fees Register is the API's business
 * and a stale amount displayed here would be a figure the applicant is not actually charged.
 */
import type { ApiErrorKind } from "@hmcts/deed-poll-api-client";
import { CHECK_ANSWERS_PATH, getJourney } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { type FeeOutcome, feeToPay, startPayment } from "../../payment/pay-for-application.js";
import { FEE_PATH, PAYMENT_RETURN_PATH } from "../../payment/payment-paths.js";
import { resetPaymentChecks } from "../../payment/payment-status.js";
import { paymentReturnUrl } from "../../payment/return-url.js";

const ID = "pay";

/** The retry link's id, so an error summary with no field to point at has somewhere to send focus. */
const TRY_AGAIN_ID = "try-again";

const en = {
  title: "Pay for your application",
  fee: (amount: string) => `The fee for this application is ${amount}.`,
  cardIntro: "You will be taken to a secure payment page to pay by debit or credit card.",
  returnNote: "When you have paid, you will be brought back to this service.",
  payButton: "Continue to payment",
  tryAgain: "Try again",
  /**
   * One message per failure kind, describing the KIND rather than repeating what the API said — its
   * messages are for logs and are only ever in English.
   *
   * Every message says the application has been sent, because it has: submission and payment are
   * separate steps, and an applicant who reads "we could not do this" after pressing Submit will
   * otherwise reasonably assume they have to start again.
   */
  failures: {
    validation: "We could not take a payment for this application. Try again in a few minutes. Your application has been sent.",
    "not-found": "We could not find your application. Check your email for the reference number before trying again.",
    conflict: "This application is not waiting for a payment. Check your email for confirmation that it has been paid for.",
    unavailable: "We could not reach the payment service. Try again in a few minutes. Your application has been sent and is waiting for payment.",
    timeout: "The payment service did not respond in time. Try again in a few minutes. Your application has been sent and is waiting for payment.",
    "invalid-response": "We could not start your payment because of a technical problem. Try again in a few minutes. Your application has been sent.",
    unknown: "We could not start your payment. Try again in a few minutes. Your application has been sent and is waiting for payment."
  } satisfies Record<ApiErrorKind, string>
};

const cy: typeof en = {
  title: "Talu am eich cais",
  fee: (amount: string) => `Y ffi ar gyfer y cais hwn yw ${amount}.`,
  cardIntro: "Byddwch yn cael eich cyfeirio at dudalen dalu ddiogel i dalu â cherdyn debyd neu gredyd.",
  returnNote: "Ar ôl i chi dalu, byddwch yn cael eich dychwelyd i'r gwasanaeth hwn.",
  payButton: "Parhau i dalu",
  tryAgain: "Ceisiwch eto",
  failures: {
    validation: "Ni allem gymryd taliad ar gyfer y cais hwn. Ceisiwch eto mewn ychydig funudau. Mae eich cais wedi'i anfon.",
    "not-found": "Ni allem ddod o hyd i'ch cais. Gwiriwch eich e-bost am y cyfeirnod cyn ceisio eto.",
    conflict: "Nid yw'r cais hwn yn aros am daliad. Gwiriwch eich e-bost i gadarnhau ei fod wedi'i dalu.",
    unavailable: "Ni allem gysylltu â'r gwasanaeth talu. Ceisiwch eto mewn ychydig funudau. Mae eich cais wedi'i anfon ac mae'n aros am daliad.",
    timeout: "Ni ymatebodd y gwasanaeth talu mewn pryd. Ceisiwch eto mewn ychydig funudau. Mae eich cais wedi'i anfon ac mae'n aros am daliad.",
    "invalid-response": "Ni allem ddechrau eich taliad oherwydd problem dechnegol. Ceisiwch eto mewn ychydig funudau. Mae eich cais wedi'i anfon.",
    unknown: "Ni allem ddechrau eich taliad. Ceisiwch eto mewn ychydig funudau. Mae eich cais wedi'i anfon ac mae'n aros am daliad."
  } satisfies Record<ApiErrorKind, string>
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = async (req, res) => {
  const copy = localeCopy(COPY, res);
  const outcome = await feeToPay(getJourney(req.session));

  // Nothing has been submitted from this session, so there is nothing to charge for. The summary is
  // where such an applicant belongs: it either offers Submit or names the question still owed.
  if (outcome.status === "not-submitted") {
    res.redirect(CHECK_ANSWERS_PATH);
    return;
  }

  res.render(ID, view(copy, outcome));
};

export const POST: RequestHandler = async (req, res) => {
  const copy = localeCopy(COPY, res);
  const state = getJourney(req.session);
  const outcome = await startPayment(state, paymentReturnUrl(req));

  switch (outcome.status) {
    case "not-submitted":
      res.redirect(303, CHECK_ANSWERS_PATH);
      return;
    case "redirect":
      // A new attempt gets the holding page's full allowance of checks back.
      resetPaymentChecks(state);
      // 303 so the browser leaves with a GET, and so a reload of this page cannot start a second
      // payment against an application that is already at the card page.
      res.redirect(303, outcome.nextUrl);
      return;
    case "resolve-status":
      // The API will not start a payment in this application's state, which usually means one has
      // already succeeded. Ask what the status is rather than guessing — see `payment-status.ts`.
      res.redirect(303, PAYMENT_RETURN_PATH);
      return;
    default:
      // Re-rendered WITHOUT the amount: the fee was fetched a request ago and asking again would be a
      // second call that can fail for the same reason. A page offering Continue to a payment that
      // cannot start is worse than one offering only a retry.
      res.render(ID, view(copy, { status: "failed", error: outcome.error }));
  }
};

/**
 * Everything the template reads.
 *
 * Listed rather than spread from `copy`, so the `fee` and `failures` members never reach Nunjucks —
 * it renders a function as "function () { … }" without complaining.
 */
function view(copy: typeof en, outcome: FeeOutcome): Record<string, unknown> {
  const resolved = outcome.status === "resolved";

  return {
    title: copy.title,
    // The sentence, not the number: the template has no business deciding how money reads.
    feeSentence: resolved ? copy.fee(formatAmount(outcome.amountPence)) : null,
    cardIntro: copy.cardIntro,
    returnNote: copy.returnNote,
    payButton: copy.payButton,
    tryAgain: copy.tryAgain,
    tryAgainId: TRY_AGAIN_ID,
    tryAgainHref: FEE_PATH,
    errors: resolved ? [] : [{ text: copy.failures[outcome.status === "failed" ? outcome.error.kind : "unknown"], href: `#${TRY_AGAIN_ID}` }]
  };
}

/**
 * Pence to a sterling amount, always with the pence shown.
 *
 * `en-GB` in both locales: a Welsh applicant reads the same "£42.00", and hard-coding the locale keeps
 * the amount identical to the figure the card page will show.
 */
function formatAmount(pence: number): string {
  return new Intl.NumberFormat("en-GB", { style: "currency", currency: "GBP" }).format(pence / 100);
}
