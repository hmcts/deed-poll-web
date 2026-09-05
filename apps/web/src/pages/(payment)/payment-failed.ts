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
 * Nothing is asked of the API here. This page states no payment status of its own: it is reached because
 * `/payment-return` was told there is no payment, and a bookmark or a reload that lands here on an
 * application that has since been paid resolves itself — the API refuses to start a second payment for a
 * paid application, and `/pay` sends that conflict back to `/payment-return` to be answered properly.
 */
import { CHECK_ANSWERS_PATH, getJourney } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { FEE_PATH } from "../../payment/payment-paths.js";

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

  if (!state.applicationId) {
    res.redirect(CHECK_ANSWERS_PATH);
    return;
  }

  res.render(ID, {
    title: copy.title,
    body: copy.body,
    sent: copy.sent,
    // Absent when the application was submitted but the reference call failed: a sentence about a
    // reference the applicant has not been given is worse than no sentence.
    referenceSentence: state.reference ? copy.reference(state.reference) : null,
    tryAgain: copy.tryAgain,
    tryAgainHref: FEE_PATH
  });
};
