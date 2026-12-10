/**
 * `/confirmation` — the end of the journey: the application is sent and the fee is paid.
 *
 * Designed rather than ported. The capture ends at the check-answers POST, so
 * `.business_context/MoJ_forms/journey-map.md` §7 records the confirmation page as "not captured" —
 * reference format, next-steps copy, expected wait time and any confirmation email are all unknown. It
 * therefore follows the GOV.UK confirmation-page pattern and earns no parity row.
 *
 * **No timescale is stated.** §7's first open question is what the confirmation shows, including the
 * expected timescale, and it is unanswered. "You will hear from us within 10 working days" would be a
 * promise the service has not made, so this page says what is true — the application and the payment
 * have been received — and nothing about when.
 *
 * ## Paid-ness is asked, never remembered
 *
 * The API is asked on every visit whether the payment succeeded, and only `paid` renders this page.
 * Anything else is redirected to the page that outcome belongs on, from the same table `/payment-return`
 * routes with, so a bookmarked or shared confirmation URL cannot show a confirmation for an application
 * that was never paid for. Nothing about paid-ness is written to the session, so there is no local state
 * for a second visit to trust — see `../../payment/payment-status.ts`.
 */
import { getAnswer, getJourney, START_AGAIN_PATH } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { signedInCitizen } from "../../auth/citizen-session.js";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { pageForOutcome } from "../../payment/payment-destination.js";
import { paymentOutcome } from "../../payment/payment-status.js";
import { applicationReference } from "../../submission/application-reference.js";

const ID = "confirmation";

/** The correspondence address collected by `/submittersemailaddress` in the shared tail. */
const CORRESPONDENCE_EMAIL_FIELD = "submittersemailaddress_email_1";

const en = {
  title: "Application complete",
  referenceLabel: "Your reference number",
  received: "We have received your application and your payment.",
  keepReference: "Keep a note of your reference number. You will need it if you contact us about your application.",
  whatNext: "What happens next",
  checking: "We will check your application.",
  contact: (email: string) => `If we need any more information, we will contact you at ${email}.`,
  /**
   * The only way out of a finished application. Every journey page is closed once one is filed, so
   * without this the browser is locked to it until the idle timeout expires — which is no use to a
   * representative filing for a second client, or to the next person on a shared machine.
   */
  anotherApplication: "Make another application",
  /**
   * Shown in place of the reference, in the rare case where the application is paid but no reference can
   * be read back — better than a panel with an empty number in it, or a fabricated one.
   */
  missingReference: "We cannot show your reference number at the moment. Your application and your payment have still been received."
};

const cy: typeof en = {
  title: "Cais wedi'i gwblhau",
  referenceLabel: "Eich cyfeirnod",
  received: "Rydym wedi derbyn eich cais a'ch taliad.",
  keepReference: "Cadwch nodyn o'ch cyfeirnod. Bydd ei angen arnoch os byddwch yn cysylltu â ni am eich cais.",
  whatNext: "Beth sy'n digwydd nesaf",
  checking: "Byddwn yn gwirio eich cais.",
  contact: (email: string) => `Os bydd angen mwy o wybodaeth arnom, byddwn yn cysylltu â chi ar ${email}.`,
  anotherApplication: "Gwneud cais arall",
  missingReference: "Ni allwn ddangos eich cyfeirnod ar hyn o bryd. Mae eich cais a'ch taliad wedi'u derbyn er hynny."
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = async (req, res) => {
  const copy = localeCopy(COPY, res);
  const state = getJourney(req.session);
  const outcome = await paymentOutcome(state, signedInCitizen(req.session)?.accessToken);

  // Only the API's word for it renders a confirmation. `checking` leaves for the holding page rather
  // than confirming a payment that may yet fail, and `not-paid` for the retry page.
  if (outcome !== "paid") {
    res.redirect(pageForOutcome(outcome));
    return;
  }

  const reference = await applicationReference(state, signedInCitizen(req.session)?.accessToken);
  const email = getAnswer(state, CORRESPONDENCE_EMAIL_FIELD);

  res.render(ID, {
    title: copy.title,
    referenceLabel: copy.referenceLabel,
    reference,
    // Either the number or the sentence explaining its absence, never neither and never both.
    missingReference: reference ? null : copy.missingReference,
    received: copy.received,
    keepReference: reference ? copy.keepReference : null,
    whatNext: copy.whatNext,
    checking: copy.checking,
    // Absent on a journey that somehow reached payment without the tail's email question, rather than a
    // sentence trailing off into an empty address.
    contactSentence: email ? copy.contact(email) : null,
    anotherApplication: copy.anotherApplication,
    startAgainPath: START_AGAIN_PATH
  });
};
