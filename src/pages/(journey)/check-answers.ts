import {
  answerGroups,
  CHECK_ANSWERS_PATH,
  CITIZENSHIP_SECTION_ROW,
  getJourney,
  getPageData,
  type JourneyState,
  journeyStatus,
  unstoredEvidencePage
} from "@hmcts/deed-poll-journey";
import { endAndLandOnTimedOut } from "../../auth/session-lifetime.js";
import { COURT_CONSIDERATION_OPTIONS, MINOR_COURT_CONSIDERATION_OPTIONS } from "../../journey/court-consideration-options.js";
import { isPostedRevisionStale, openDraftUploads } from "../../journey/draft-session.js";
import { createJourneyPage, renderJourneyPage } from "../../journey/journey-page.js";
import { payForJourney } from "../../payment/pay-for-application.js";
import { CONFIRMATION_PATH, PAYMENT_UNAVAILABLE_PATH, paymentReturnPath } from "../../payment/payment-paths.js";
import { resetPaymentChecks } from "../../payment/payment-status.js";
import { recordSecurityEvent } from "../../security/security-event.js";

const ID = "check-answers";

/** The Submit button's id, so an error summary that has no field to point at can point at it. */
const SUBMIT_BUTTON_ID = "submit";

/**
 * Row labels, and the two defects they exist to fix.
 *
 * The labels are the captured summary's, verbatim
 * (`.business_context/MoJ_forms/journey-map.md` §6 and the `Step_14_CYA` capture) — with two exceptions:
 *
 *   - **D9** — the captured row for `/ajconsent` reads "Declaration", and a minor application shows a
 *     second row also reading "Declaration" for the declaration made on the minor's behalf. Two rows
 *     with one label cannot be told apart, so each says what it declares.
 *   - **D10** — the legal-rep and on-behalf branches collect two email addresses and the captured
 *     summary labels both "Email address". Each says whose it is.
 *
 * The minor journey's rows are the captured minor summary's (`Step_15_CYA`), with the minor's date of birth as one
 * row (its age and "16 or 17" questions are not built) and three new labels the capture has no rows for: the
 * additional parent's, and the minor's letter of consent. An unlabelled row falls back to its field name, which is
 * visible and wrong, and `should label every row it shows` fails on it.
 */
const en = {
  title: "Check your answers",
  rows: {
    journeytype_radios_1: "Are you changing the name of an adult or a minor?",
    ajyourself_radios_1: "Are you applying to change your own name?",
    parentsdetails_text_5: "Forenames",
    parentsdetails_text_6: "Middle names (optional)",
    parentsdetails_text_4: "Surname",
    parentsdetails_text_2: "What is your relationship to the minor?",
    parentsdetails_address_1: "Address",
    parentsdetails_radios_1: "Is there more than one person with parental responsibility?",
    additionalparentdetails_text_1: "Additional parent or guardian's forenames",
    additionalparentdetails_text_2: "Additional parent or guardian's middle names (optional)",
    additionalparentdetails_text_3: "Additional parent or guardian's surname",
    additionalparentdetails_text_4: "What is their relationship to the minor?",
    minorsnewname_text_1: "Minor's new forenames",
    minorsnewname_text_2: "Minor's new middle names (optional)",
    minorsnewname_text_3: "Minor's new surname",
    minorsoldname_text_1: "Minor's old forenames",
    minorsoldname_text_2: "Minor's old middle names (optional)",
    minorsoldname_text_3: "Minor's old surname",
    minorsmaritalstatus_radios_1: "Minor's marital status",
    minorsdateofbirthandstatus_date_1: "Minor's date of birth",
    minorsconsentletter_multiupload_1: "Minor's letter of consent",
    consentlettertolodgeonbehalfofanadult_multiupload_1: "Consent letter",
    legalrepresentative_text_1: "Your full name",
    legalrepresentative_address_1: "Your address",
    ajnewname_text_1: "Applicant's new forenames",
    ajnewname_text_2: "Applicant's new middle names (optional)",
    ajnewname_text_3: "Applicant's new surname",
    ajoldname_text_1: "Applicant's old forenames",
    ajoldname_text_2: "Applicant's old middle names (optional)",
    ajoldname_text_3: "Applicant's old surname",
    applicantsaddress_address_1: "Applicant's address",
    ajcurrentstatus_radios_1: "Applicant's legal marital status",
    ajnationality_radios_1: "Applicant's nationality",
    naturalisation_radios_1: "Certificate of naturalisation or registration",
    placeofbirth_select_1: "Country of birth",
    dateofbirth_date_1: "Date of birth",
    parentstatusatbirth_radios_1: "Parent's status when the applicant was born",
    britishcitizen_radios_1: "British citizenship",
    [CITIZENSHIP_SECTION_ROW]: "Section of the British Nationality Act 1981",
    ajuploadsupporting_multiupload_1: "Supporting documents",
    courtconsideration_checkboxes_1: "Anything for the court to consider",
    courtconsideration_textarea_1: "What you want the court to consider",
    courtconsiderationdocuments_multiupload_1: "Evidence for the court",
    // D9: each declaration says what it declares, so the two cannot be confused on a minor application.
    ajconsent_checkboxes_1: "Declaration that the information given is true",
    onbehalfofminordeclaration_checkboxes_1: "Declaration made on behalf of the minor",
    // D10: each email address says whose it is, so the two can be told apart on the branches that
    // collect both.
    submittersemailaddress_email_1: "Email address for correspondence",
    legalrepresentative_email_1: "Your email address, for queries about the application",
    contacttelephonenumber_number_1: "Contact number"
  },
  // The court-consideration answer is saved as codes; the summary shows the words the citizen ticked.
  values: { courtconsideration_checkboxes_1: COURT_CONSIDERATION_OPTIONS.en },
  // `<h2>` groupings exactly as the captured summary has them: most pages get none, which is why early
  // rows sit under no heading at all. Faithful rather than tidied — the grouping is not a listed defect.
  sections: {
    legalrepresentative: "Your details",
    parentsdetails: "Name of person with parental responsibility",
    // Not in the capture, which has no rows for a second parent: the heading says whose the rows are.
    additionalparentdetails: "Additional parent or guardian",
    minorsnewname: "Minor's new name in full",
    minorsoldname: "Minor's old name in full",
    minorsdateofbirthandstatus: "Minor's date of birth",
    onbehalfofminordeclaration: "Make a declaration on behalf of the minor",
    ajnewname: "Applicant's new name in full",
    ajoldname: "Applicant's old name in full",
    ajnationality: "Applicant's nationality"
  },
  change: "Change",
  changeVisuallyHidden: (label: string) => `Your answer for ${label}`,
  notProvided: "Not provided",
  confirmed: "Confirmed",
  undeterminedSection: "To be checked by a caseworker",
  months: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  sendHeading: "Now send your application",
  sendBody: "By submitting this application you confirm that the details you are providing are correct to the best of your knowledge.",
  submitButton: "Submit",
  incomplete: "You still have questions to answer before you can send this application.",
  incompleteLink: "Answer the remaining questions",
  blockers: {
    incomplete: "You have not answered every question. Answer the remaining questions before sending this application.",
    "no-citizenship-section":
      "We have not worked out which section of the British Nationality Act 1981 applies to you. Answer the citizenship questions before sending this application.",
    "unstored-evidence":
      "This service cannot receive documents online yet. Your application has not been sent and no payment has been taken. Contact us to find out how to apply."
  },
  // Shown in place of Submit, over the `unstored-evidence` blocker, while the journey holds evidence the api has not
  // stored (`docs/plans/completed/20261213-upload-evidence-gate.md`, decision 4). The contact details are `serviceConfig`'s.
  cannotSendHeading: "You cannot send this application online yet",
  sendMessage: "Send us a message",
  telephone: "Telephone",
  // Failures are described by KIND, not by repeating what the API said: its messages are for logs and
  // are only ever in English, and this page has to read in the applicant's language.
  stale: "This application was changed in another window since you opened this page. Check the answers below, then send it again.",
  failures: {
    validation: "There is a problem with the answers given. Check your answers and try again.",
    "not-found": "We could not find this application. Start again to send it.",
    conflict: "This application has already been sent. Check your email for the reference number.",
    unavailable: "We could not send your application because the service is unavailable. Try again in a few minutes. Your answers have been saved.",
    timeout: "We could not send your application in time. Try again in a few minutes. Your answers have been saved.",
    "invalid-response": "We could not send your application because of a technical problem. Try again in a few minutes.",
    // `auth` is this service failing to authenticate itself, never the applicant: they are anonymous
    // and hold no credential, so anything about permission or signing in would be both wrong and
    // alarming. It reads as the technical problem it is.
    auth: "We could not send your application because of a technical problem. Try again in a few minutes. Your answers have been saved.",
    unauthorized: "We could not send your application because of a technical problem. Try again in a few minutes. Your answers have been saved.",
    "too-large": "We could not send your application because of a technical problem. Try again in a few minutes. Your answers have been saved.",
    "payment-required": "We could not send your application because it has not been paid for. Your answers have been saved.",
    unknown: "We could not send your application. Try again in a few minutes. Your answers have been saved."
  }
};

const cy: typeof en = {
  title: "Gwiriwch eich atebion",
  rows: {
    journeytype_radios_1: "A ydych yn newid enw oedolyn neu blentyn dan oed?",
    ajyourself_radios_1: "A ydych yn gwneud cais i newid eich enw eich hun?",
    // TODO(welsh): the minor journey's rows, to `minorsconsentletter_multiupload_1`, are English placeholders until
    // translated.
    parentsdetails_text_5: "Forenames",
    parentsdetails_text_6: "Middle names (optional)",
    parentsdetails_text_4: "Surname",
    parentsdetails_text_2: "What is your relationship to the minor?",
    parentsdetails_address_1: "Address",
    parentsdetails_radios_1: "Is there more than one person with parental responsibility?",
    additionalparentdetails_text_1: "Additional parent or guardian's forenames",
    additionalparentdetails_text_2: "Additional parent or guardian's middle names (optional)",
    additionalparentdetails_text_3: "Additional parent or guardian's surname",
    additionalparentdetails_text_4: "What is their relationship to the minor?",
    minorsnewname_text_1: "Minor's new forenames",
    minorsnewname_text_2: "Minor's new middle names (optional)",
    minorsnewname_text_3: "Minor's new surname",
    minorsoldname_text_1: "Minor's old forenames",
    minorsoldname_text_2: "Minor's old middle names (optional)",
    minorsoldname_text_3: "Minor's old surname",
    minorsmaritalstatus_radios_1: "Minor's marital status",
    minorsdateofbirthandstatus_date_1: "Minor's date of birth",
    minorsconsentletter_multiupload_1: "Minor's letter of consent",
    // TODO(welsh): the next three are English placeholders until translated.
    consentlettertolodgeonbehalfofanadult_multiupload_1: "Consent letter",
    legalrepresentative_text_1: "Your full name",
    legalrepresentative_address_1: "Your address",
    ajnewname_text_1: "Enwau cyntaf newydd y ceisydd",
    ajnewname_text_2: "Enwau canol newydd y ceisydd (dewisol)",
    ajnewname_text_3: "Cyfenw newydd y ceisydd",
    ajoldname_text_1: "Enwau cyntaf blaenorol y ceisydd",
    ajoldname_text_2: "Enwau canol blaenorol y ceisydd (dewisol)",
    ajoldname_text_3: "Cyfenw blaenorol y ceisydd",
    applicantsaddress_address_1: "Cyfeiriad y ceisydd",
    ajcurrentstatus_radios_1: "Statws priodasol cyfreithiol y ceisydd",
    ajnationality_radios_1: "Cenedligrwydd y ceisydd",
    naturalisation_radios_1: "Tystysgrif brodori neu gofrestru",
    placeofbirth_select_1: "Gwlad geni",
    dateofbirth_date_1: "Dyddiad geni",
    parentstatusatbirth_radios_1: "Statws y rhiant pan gafodd y ceisydd ei eni",
    britishcitizen_radios_1: "Dinasyddiaeth Brydeinig",
    [CITIZENSHIP_SECTION_ROW]: "Adran o Ddeddf Cenedligrwydd Prydeinig 1981",
    ajuploadsupporting_multiupload_1: "Dogfennau ategol",
    // TODO(welsh): the next three are English placeholders until translated.
    courtconsideration_checkboxes_1: "Anything for the court to consider",
    courtconsideration_textarea_1: "What you want the court to consider",
    courtconsiderationdocuments_multiupload_1: "Evidence for the court",
    ajconsent_checkboxes_1: "Datganiad bod yr wybodaeth a roddwyd yn wir",
    onbehalfofminordeclaration_checkboxes_1: "Datganiad a wnaed ar ran y plentyn dan oed",
    submittersemailaddress_email_1: "Cyfeiriad e-bost ar gyfer gohebiaeth",
    legalrepresentative_email_1: "Eich cyfeiriad e-bost, ar gyfer ymholiadau am y cais",
    contacttelephonenumber_number_1: "Rhif cyswllt"
  },
  values: { courtconsideration_checkboxes_1: COURT_CONSIDERATION_OPTIONS.cy },
  sections: {
    // TODO(welsh): English placeholder until translated.
    legalrepresentative: "Your details",
    // TODO(welsh): the minor journey's headings, to `onbehalfofminordeclaration`, are English placeholders until
    // translated.
    parentsdetails: "Name of person with parental responsibility",
    additionalparentdetails: "Additional parent or guardian",
    minorsnewname: "Minor's new name in full",
    minorsoldname: "Minor's old name in full",
    minorsdateofbirthandstatus: "Minor's date of birth",
    onbehalfofminordeclaration: "Make a declaration on behalf of the minor",
    ajnewname: "Enw newydd llawn y ceisydd",
    ajoldname: "Enw llawn blaenorol y ceisydd",
    ajnationality: "Cenedligrwydd y ceisydd"
  },
  change: "Newid",
  changeVisuallyHidden: (label: string) => `Eich ateb ar gyfer ${label}`,
  notProvided: "Heb ei ddarparu",
  confirmed: "Wedi'i gadarnhau",
  undeterminedSection: "I'w wirio gan weithiwr achos",
  months: ["Ionawr", "Chwefror", "Mawrth", "Ebrill", "Mai", "Mehefin", "Gorffennaf", "Awst", "Medi", "Hydref", "Tachwedd", "Rhagfyr"],
  sendHeading: "Nawr anfonwch eich cais",
  sendBody: "Drwy gyflwyno'r cais hwn, rydych yn cadarnhau bod y manylion a roddwyd gennych yn gywir hyd eithaf eich gwybodaeth.",
  submitButton: "Cyflwyno",
  incomplete: "Mae gennych gwestiynau i'w hateb o hyd cyn i chi allu anfon y cais hwn.",
  incompleteLink: "Atebwch y cwestiynau sy'n weddill",
  blockers: {
    incomplete: "Nid ydych wedi ateb pob cwestiwn. Atebwch y cwestiynau sy'n weddill cyn anfon y cais hwn.",
    "no-citizenship-section":
      "Nid ydym wedi gweithio allan pa adran o Ddeddf Cenedligrwydd Prydeinig 1981 sy'n berthnasol i chi. Atebwch y cwestiynau dinasyddiaeth cyn anfon y cais hwn.",
    // TODO(welsh): English placeholder until translated.
    "unstored-evidence":
      "This service cannot receive documents online yet. Your application has not been sent and no payment has been taken. Contact us to find out how to apply."
  },
  // TODO(welsh): `cannotSendHeading` is an English placeholder until translated.
  cannotSendHeading: "You cannot send this application online yet",
  sendMessage: "Anfonwch neges atom",
  telephone: "Ffôn",
  stale: "Mae'r cais hwn wedi'i newid mewn ffenestr arall ers i chi agor y dudalen hon. Gwiriwch yr atebion isod, yna anfonwch ef eto.",
  failures: {
    validation: "Mae problem gyda'r atebion a roddwyd. Gwiriwch eich atebion a cheisiwch eto.",
    "not-found": "Ni allem ddod o hyd i'r cais hwn. Dechreuwch eto i'w anfon.",
    conflict: "Mae'r cais hwn wedi'i anfon yn barod. Gwiriwch eich e-bost am y cyfeirnod.",
    unavailable: "Ni allem anfon eich cais oherwydd nad yw'r gwasanaeth ar gael. Ceisiwch eto mewn ychydig funudau. Mae eich atebion wedi'u cadw.",
    timeout: "Ni allem anfon eich cais mewn pryd. Ceisiwch eto mewn ychydig funudau. Mae eich atebion wedi'u cadw.",
    "invalid-response": "Ni allem anfon eich cais oherwydd problem dechnegol. Ceisiwch eto mewn ychydig funudau.",
    auth: "Ni allem anfon eich cais oherwydd problem dechnegol. Ceisiwch eto mewn ychydig funudau. Mae eich atebion wedi'u cadw.",
    unauthorized: "Ni allem anfon eich cais oherwydd problem dechnegol. Ceisiwch eto mewn ychydig funudau. Mae eich atebion wedi'u cadw.",
    "too-large": "Ni allem anfon eich cais oherwydd problem dechnegol. Ceisiwch eto mewn ychydig funudau. Mae eich atebion wedi'u cadw.",
    "payment-required": "Ni allem anfon eich cais gan nad yw wedi'i dalu amdano. Mae eich atebion wedi'u cadw.",
    unknown: "Ni allem anfon eich cais. Ceisiwch eto mewn ychydig funudau. Mae eich atebion wedi'u cadw."
  }
};

// The shared rows that name the applicant, said of the minor on the minor route (spec defect D6, plan decision 13).
// Laid over the copy above when the journey type is Minor.
const minorEn = {
  rows: {
    ajnationality_radios_1: "Minor's nationality",
    naturalisation_radios_1: "Minor's certificate of naturalisation or registration",
    placeofbirth_select_1: "Minor's country of birth",
    parentstatusatbirth_radios_1: "Parent's status when the minor was born"
  },
  values: { courtconsideration_checkboxes_1: MINOR_COURT_CONSIDERATION_OPTIONS.en },
  sections: { ajnationality: "Minor's nationality" },
  blockers: {
    "no-citizenship-section":
      "We have not worked out which section of the British Nationality Act 1981 applies to the minor. Answer the citizenship questions before sending this application."
  }
};

// TODO(welsh): English placeholders awaiting translation.
const minorCy = {
  rows: {
    ajnationality_radios_1: "Minor's nationality",
    naturalisation_radios_1: "Minor's certificate of naturalisation or registration",
    placeofbirth_select_1: "Minor's country of birth",
    parentstatusatbirth_radios_1: "Parent's status when the minor was born"
  },
  values: { courtconsideration_checkboxes_1: MINOR_COURT_CONSIDERATION_OPTIONS.cy },
  sections: { ajnationality: "Minor's nationality" },
  blockers: {
    "no-citizenship-section":
      "We have not worked out which section of the British Nationality Act 1981 applies to the minor. Answer the citizenship questions before sending this application."
  }
};

export const { GET, POST } = createJourneyPage(
  ID,
  { en, cy },
  {
    // The gate decides from the held files, so they are the api's list and not what the session last remembered
    // (plan `docs/plans/20261214-citizen-5b-web-evidence-uploads.md`, decision 3).
    load: openDraftUploads,
    minorCopy: { en: minorEn, cy: minorCy },
    view: ({ state, copy }) => summaryView(state, copy),

    /**
     * The only POST in the service that is not "validate this page and continue".
     *
     * A refused submission re-renders the summary with an error summary rather than redirecting: the
     * applicant is already on the page that shows what is wrong, and a redirect would lose the reason.
     */
    post: async ({ req, res, page, copy }) => {
      // The summary was rendered from an older draft, so what the citizen confirmed is not what would be sent.
      // Showing the current answers and asking again is the only safe response: the submit call carries no revision.
      if (isPostedRevisionStale(req)) {
        renderJourneyPage(
          res,
          ID,
          { ...getPageData(page, req.session), errors: [{ text: copy.stale, href: `#${SUBMIT_BUTTON_ID}` }], fieldErrors: {} },
          summaryView(getJourney(req.session), copy)
        );
        return true;
      }

      // Pay, then submit (plan `docs/plans/completed/20261210-govuk-pay-cutover.md`, decision 1): this starts the payment, and
      // the return route submits once the api reports it `success`. Every redirect is a 303, so a reload cannot
      // re-post Submit.
      const outcome = await payForJourney(req.session);

      switch (outcome.status) {
        case "redirect":
          // A new attempt gets the holding page's full allowance of checks back.
          resetPaymentChecks(getJourney(req.session));
          recordSecurityEvent({ name: "payment-started", reason: "handed-over" }, req.route?.path);
          res.redirect(303, outcome.nextUrl);
          return true;
        case "already-paid":
          recordSecurityEvent({ name: "payment-started", reason: "already-paid" }, req.route?.path);
          res.redirect(303, paymentReturnPath(outcome.applicationId));
          return true;
        case "submitted":
          res.redirect(303, CONFIRMATION_PATH);
          return true;
        case "not-found":
          res.redirect(303, CHECK_ANSWERS_PATH);
          return true;
        case "unavailable":
          res.redirect(303, PAYMENT_UNAVAILABLE_PATH);
          return true;
      }

      // A 401 means the citizen's sign-in is over, which a page-save treats the same way (decision 4 of the save-and-return plan).
      if (outcome.status === "failed" && outcome.error.kind === "unauthorized") {
        await endAndLandOnTimedOut(req, res, "token-refused");
        return true;
      }

      const problem =
        outcome.status === "blocked"
          ? { text: copy.blockers[outcome.blocker.kind], href: outcome.blocker.page }
          : // Nothing on this page caused the failure, so the summary link returns focus to the button
            // that was pressed — which is also where the applicant retries from.
            { text: copy.failures[outcome.error.kind], href: `#${SUBMIT_BUTTON_ID}` };

      renderJourneyPage(res, ID, { ...getPageData(page, req.session), errors: [problem], fieldErrors: {} }, summaryView(getJourney(req.session), copy));
      return true;
    }
  }
);

/** Everything the template reads. Listed rather than spread, so no copy FUNCTION reaches Nunjucks. */
function summaryView(state: JourneyState, copy: typeof en): Record<string, unknown> {
  const status = journeyStatus(state);
  const unstoredPage = status.complete ? unstoredEvidencePage(state) : null;

  return {
    groups: answerGroups(state, copy),
    complete: status.complete,
    nextPage: status.nextPage,
    // Not `errors`: this is spread over the view model, and would hide a POST's own error. The template shows it
    // only when there is no other, so a GET says why there is no Submit without the citizen having to press it.
    evidenceErrors: unstoredPage === null ? [] : [{ text: copy.blockers["unstored-evidence"], href: unstoredPage }],
    cannotSendHeading: copy.cannotSendHeading,
    sendMessage: copy.sendMessage,
    telephone: copy.telephone,
    submitButtonId: SUBMIT_BUTTON_ID,
    sendHeading: copy.sendHeading,
    sendBody: copy.sendBody,
    submitButton: copy.submitButton,
    incomplete: copy.incomplete,
    incompleteLink: copy.incompleteLink
  };
}
