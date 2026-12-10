/**
 * `/payment-failed` — no payment was taken, and another attempt can be made on the same application.
 *
 * Serves two outcomes the applicant cannot act on differently, so they share a page:
 *
 *   - the payment was declined, cancelled or errored at the provider;
 *   - no payment was ever started, which is what an applicant who left the card page without paying
 *     looks like when they come back — the abandoned-payment case.
 *
 * The copy therefore says what is true of both — no payment has been received — rather than asserting a
 * card was declined. What matters to the applicant is identical in either case: the application is sent,
 * it is waiting for payment, and the fee page will take another attempt against it.
 *
 * ## Unpaid-ness is asked, never assumed
 *
 * Every sentence here asserts that no payment has been received, so the API is asked on every visit and
 * only `not-paid` renders — through the same table `/payment-return`, `/pay` and `/confirmation` route
 * with (`../../payment/payment-destination.ts`), so no two of them can disagree about where an outcome
 * belongs. It used to state the outcome without checking it, on the reasoning that a stale visit resolves
 * itself once "try again" is followed. It does resolve — but not before telling an applicant whose
 * payment succeeded that it did not, which is the same defect as a confirmation page for an unpaid
 * application, in the other direction.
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
  title: "Your payment was not completed",
  body: "We have not received a payment for this application.",
  sent: "Your application has been sent and is waiting for payment. You can try the payment again.",
  reference: (reference: string) => `Your application reference is ${reference}.`,
  tryAgain: "Try the payment again"
};

const cy: typeof en = {
  title: "Ni chwblhawyd eich taliad",
  body: "Nid ydym wedi derbyn taliad ar gyfer y cais hwn.",
  sent: "Mae eich cais wedi'i anfon ac mae'n aros am daliad. Gallwch geisio talu eto.",
  reference: (reference: string) => `Cyfeirnod eich cais yw ${reference}.`,
  tryAgain: "Ceisiwch dalu eto"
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

  // `checking` leaves for the holding page rather than asserting a payment failed that may yet succeed,
  // and `paid` for the confirmation.
  if (outcome !== "not-paid") {
    res.redirect(pageForOutcome(outcome));
    return;
  }

  res.render(ID, {
    title: copy.title,
    body: copy.body,
    sent: copy.sent,
    // Pay comes before submit, so there is no reference yet on an unpaid draft.
    referenceSentence: state.reference ? copy.reference(state.reference) : null,
    tryAgain: copy.tryAgain,
    tryAgainHref: FEE_PATH
  });
};
