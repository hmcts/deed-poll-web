import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { emptyJourney, type JourneyState } from "./answer-store.js";
import {
  answerGroups,
  CITIZENSHIP_SECTION_ROW,
  journeyStatus,
  onRouteAnswers,
  onRouteUploads,
  type SummaryCopy,
  submissionBlocker,
  unstoredEvidencePage
} from "./check-answers.js";
import { pageForPath } from "./page-registry.js";
import { AJCONSENT_DECLARATION } from "./pages/ajconsent.js";
import { ONBEHALFOFMINOR_DECLARATION } from "./pages/onbehalfofminordeclaration.js";

/**
 * Copy stands in for a page file's `en` object. Deliberately terse: what is under test is which rows
 * appear, in what order, with what values — not the wording, which lives in the page file.
 */
const COPY: SummaryCopy = {
  rows: {
    journeytype_radios_1: "Adult or minor",
    ajyourself_radios_1: "Own name",
    parentsdetails_text_5: "Parent forenames",
    parentsdetails_text_6: "Parent middle names",
    parentsdetails_text_4: "Parent surname",
    parentsdetails_text_2: "Relationship",
    parentsdetails_address_1: "Parent address",
    parentsdetails_radios_1: "More than one parent",
    additionalparentdetails_text_1: "Second parent forenames",
    additionalparentdetails_text_2: "Second parent middle names",
    additionalparentdetails_text_3: "Second parent surname",
    additionalparentdetails_text_4: "Second parent relationship",
    minorsnewname_text_1: "Minor new forenames",
    minorsnewname_text_2: "Minor new middle names",
    minorsnewname_text_3: "Minor new surname",
    minorsoldname_text_1: "Minor old forenames",
    minorsoldname_text_2: "Minor old middle names",
    minorsoldname_text_3: "Minor old surname",
    minorsmaritalstatus_radios_1: "Minor marital status",
    minorsdateofbirthandstatus_date_1: "Minor date of birth",
    minorsconsentletter_multiupload_1: "Minor consent letter",
    consentlettertolodgeonbehalfofanadult_multiupload_1: "Consent letter",
    legalrepresentative_text_1: "Your full name",
    legalrepresentative_email_1: "Your email address",
    legalrepresentative_address_1: "Your address",
    ajnewname_text_1: "New forenames",
    ajnewname_text_2: "New middle names (optional)",
    ajnewname_text_3: "New surname",
    ajoldname_text_1: "Old forenames",
    ajoldname_text_2: "Old middle names (optional)",
    ajoldname_text_3: "Old surname",
    applicantsaddress_address_1: "Address",
    ajcurrentstatus_radios_1: "Marital status",
    ajnationality_radios_1: "Nationality",
    naturalisation_radios_1: "Naturalisation",
    placeofbirth_select_1: "Country of birth",
    dateofbirth_date_1: "Date of birth",
    britishcitizen_radios_1: "British citizen",
    [CITIZENSHIP_SECTION_ROW]: "Act section",
    ajuploadsupporting_multiupload_1: "Documents",
    courtconsideration_checkboxes_1: "Anything for the court to consider",
    courtconsideration_textarea_1: "What you want the court to consider",
    courtconsiderationdocuments_multiupload_1: "Evidence for the court",
    ajconsent_checkboxes_1: "Declaration that the information given is true",
    onbehalfofminordeclaration_checkboxes_1: "Declaration made on behalf of the minor",
    submittersemailaddress_email_1: "Email address for correspondence",
    contacttelephonenumber_number_1: "Contact number"
  },
  sections: {
    ajnewname: "New name in full",
    parentsdetails: "Parent",
    additionalparentdetails: "Second parent",
    minorsnewname: "Minor new name",
    minorsoldname: "Minor old name",
    minorsdateofbirthandstatus: "Minor date of birth",
    onbehalfofminordeclaration: "Minor declaration"
  },
  change: "Change",
  changeVisuallyHidden: (label) => `Your answer for ${label}`,
  notProvided: "Not provided",
  confirmed: "Confirmed",
  undeterminedSection: "To be checked by a caseworker",
  months: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"]
};

const UPLOAD_FIELD = "ajuploadsupporting_multiupload_1";
const CONSENT_FIELD = "consentlettertolodgeonbehalfofanadult_multiupload_1";
const LEGAL_REPRESENTATIVE = "No, I am a legal representative changing a client's name";
const ON_BEHALF = "No, I am completing this form on behalf of someone else, who is unable to complete the form";
const YOUR_DETAILS = ["legalrepresentative_text_1", "legalrepresentative_email_1", "legalrepresentative_address_1"];
// Stored, as only the future upload will make a file: the rest of the summary is not about the gate.
const STORED_FILE = { id: "1", name: "birth-certificate.pdf", mimeType: "application/pdf", size: 2048, documentId: "doc-1" };
const MINOR_CONSENT_FIELD = "minorsconsentletter_multiupload_1";
const MINOR_CONSENT_FILE = { id: "3", name: "minor-consent.pdf", mimeType: "application/pdf", size: 1024, documentId: "doc-3" };
const CONSENT_FILE = { id: "2", name: "consent.pdf", mimeType: "application/pdf", size: 1024, documentId: "doc-2" };

describe("journeyStatus", () => {
  it("should report the first page of the service when nothing has been answered", () => {
    expect(journeyStatus(emptyJourney())).toEqual({ complete: false, nextPage: "/journeytype" });
  });

  it("should report the page the applicant stopped at, not the last page of the service", () => {
    const state = ownNameJourney();
    delete state.answers.ajcurrentstatus_radios_1;

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/ajcurrentstatus" });
  });

  it("should count an upload page as answered when a file is HELD, since Continue posts none", () => {
    const state = ownNameJourney();
    state.uploads = {};

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/ajuploadsupporting" });
  });

  it("should report complete once every page on the route has been answered", () => {
    expect(journeyStatus(ownNameJourney())).toEqual({ complete: true, nextPage: null });
  });

  it("should report incomplete when changing an answer inserts pages that have no answer yet", () => {
    // Reversing the naturalisation answer adds place and date of birth, which this journey never
    // answered. The route is longer than it was, so the journey is no longer complete.
    const state = ownNameJourney();
    state.answers.naturalisation_radios_1 = "No";

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/placeofbirth" });
  });

  it("should report a representative branch incomplete at Your details until it is answered", () => {
    const state = ownNameJourney();
    state.answers.ajyourself_radios_1 = LEGAL_REPRESENTATIVE;

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/legalrepresentative" });
  });
});

describe("submissionBlocker", () => {
  it("should refuse an incomplete journey, naming the page still owed an answer", () => {
    expect(submissionBlocker(emptyJourney())).toEqual({ kind: "incomplete", page: "/journeytype" });
  });

  it("should refuse an application whose citizenship question was never resolved (I-1)", () => {
    const state = ownNameJourney();
    delete state.citizenship;

    expect(submissionBlocker(state)).toEqual({ kind: "no-citizenship-section", page: "/citizenshipsection" });
  });

  it("should allow an undetermined section through, because it is recorded rather than missing (NAT-6)", () => {
    const state = ownNameJourney();
    state.citizenship = { section: null, provenance: "awaiting-caseworker" };

    expect(submissionBlocker(state)).toBeNull();
  });

  it("should allow a complete journey with a derived section", () => {
    expect(submissionBlocker(ownNameJourney())).toBeNull();
  });

  it("should refuse a complete journey holding evidence the api has not stored, naming the upload page", () => {
    const state = ownNameJourney();
    state.uploads = { [UPLOAD_FIELD]: [STORED_FILE, { ...STORED_FILE, id: "2", documentId: undefined }] };

    expect(submissionBlocker(state)).toEqual({ kind: "unstored-evidence", page: "/ajuploadsupporting" });
  });

  it("should report an incomplete journey before unstored evidence", () => {
    const state = ownNameJourney();
    delete state.answers.contacttelephonenumber_number_1;
    state.uploads = { [UPLOAD_FIELD]: [{ ...STORED_FILE, documentId: undefined }] };

    expect(submissionBlocker(state)?.kind).toBe("incomplete");
  });
});

describe("the married-minor exit", () => {
  it("should report a married minor's journey incomplete at /apply-as-an-adult, so it can never reach payment", () => {
    const state = marriedMinorJourney();

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/apply-as-an-adult" });
    expect(submissionBlocker(state)).toEqual({ kind: "incomplete", page: "/apply-as-an-adult" });
  });
});

describe("the minor's consent letter", () => {
  // These journeys stop at the citizenship answers, so `submissionBlocker` answers "incomplete". The gate's
  // own walk, `unstoredEvidencePage`, is what decides here.
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should put /minorsconsentletter on a 16-year-old's route and send its files", () => {
    const state = minorJourney("2010");

    expect(routePages(state)).toContain("/minorsconsentletter");
    expect(onRouteUploads(state)[MINOR_CONSENT_FIELD]).toEqual([MINOR_CONSENT_FILE]);
  });

  it("should name /minorsconsentletter as unstored evidence when a 16-year-old's consent letter is not stored", () => {
    const state = minorJourney("2010");
    state.uploads = { ...state.uploads, [MINOR_CONSENT_FIELD]: [{ ...MINOR_CONSENT_FILE, documentId: undefined }] };

    expect(unstoredEvidencePage(state)).toBe("/minorsconsentletter");
  });

  it("should neither block on nor send a consent letter left over when the date makes the minor 15", () => {
    const state = minorJourney("2011");
    state.uploads = { ...state.uploads, [MINOR_CONSENT_FIELD]: [{ ...MINOR_CONSENT_FILE, documentId: undefined }] };

    expect(routePages(state)).not.toContain("/minorsconsentletter");
    expect(unstoredEvidencePage(state)).toBeNull();
    expect(onRouteUploads(state)[MINOR_CONSENT_FIELD]).toBeUndefined();
  });

  it("should report a 17-year-old with no consent letter held incomplete at the consent letter page", () => {
    const state = minorJourney("2009");
    delete state.uploads?.[MINOR_CONSENT_FIELD];

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/minorsconsentletter" });
  });
});

describe("the court-consideration evidence", () => {
  const EVIDENCE_FIELD = "courtconsiderationdocuments_multiupload_1";
  const EVIDENCE_FILE = { id: "4", name: "police-report.pdf", mimeType: "application/pdf", size: 1024, documentId: "doc-4" };

  it("should stop the route at /courtconsiderationdocuments when a reason is ticked and the page has not been reached", () => {
    const state = withReason(ownNameJourney());

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/courtconsiderationdocuments" });
  });

  it("should count /courtconsiderationdocuments answered once the citizen continued past it with no files", () => {
    const state = withReason(ownNameJourney());
    state.visited = ["/courtconsiderationdocuments"];

    expect(journeyStatus(state)).toEqual({ complete: true, nextPage: null });
    expect(unstoredEvidencePage(state)).toBeNull();
  });

  it("should send its files and name it as unstored evidence when a file on the route is not stored", () => {
    const state = withReason(ownNameJourney());
    state.uploads = { ...state.uploads, [EVIDENCE_FIELD]: [EVIDENCE_FILE] };

    expect(journeyStatus(state)).toEqual({ complete: true, nextPage: null });
    expect(onRouteUploads(state)[EVIDENCE_FIELD]).toEqual([EVIDENCE_FILE]);

    state.uploads = { ...state.uploads, [EVIDENCE_FIELD]: [{ ...EVIDENCE_FILE, documentId: undefined }] };
    expect(unstoredEvidencePage(state)).toBe("/courtconsiderationdocuments");
  });

  it("should neither block on nor send its files when the answer is None", () => {
    const state = ownNameJourney();
    state.uploads = { ...state.uploads, [EVIDENCE_FIELD]: [{ ...EVIDENCE_FILE, documentId: undefined }] };

    expect(unstoredEvidencePage(state)).toBeNull();
    expect(onRouteUploads(state)[EVIDENCE_FIELD]).toBeUndefined();
    expect(journeyStatus(state)).toEqual({ complete: true, nextPage: null });
  });

  describe("on the summary", () => {
    const VALUES_COPY: SummaryCopy = {
      ...COPY,
      values: { courtconsideration_checkboxes_1: { NonPublication: "Do not publish", Other: "Something <else>", None: "Nothing else" } }
    };

    it("should show the ticked options' text one per line, escaped, rather than their codes when the copy names them", () => {
      const state = withReason(ownNameJourney());
      state.answers.courtconsideration_checkboxes_1 = ["NonPublication", "Other"];

      const row = summaryRow(state, "Anything for the court to consider");

      expect(row?.value).toEqual({ html: "Do not publish<br>Something &lt;else&gt;" });
    });

    it("should show a single ticked option posted as a bare string as its text", () => {
      const state = ownNameJourney();
      state.answers.courtconsideration_checkboxes_1 = "None";

      expect(summaryRow(state, "Anything for the court to consider")?.value).toEqual({ html: "Nothing else" });
    });

    it("should place the three rows after the supporting documents and before the declaration when a reason is ticked", () => {
      const state = withReason(ownNameJourney());
      state.uploads = { ...state.uploads, [EVIDENCE_FIELD]: [EVIDENCE_FILE] };

      const labels = summaryLabels(state);
      const documents = labels.indexOf("Documents");

      expect(labels.slice(documents, documents + 5)).toEqual([
        "Documents",
        "Anything for the court to consider",
        "What you want the court to consider",
        "Evidence for the court",
        "Declaration that the information given is true"
      ]);
      expect(summaryRow(state, "What you want the court to consider")?.value).toEqual({ text: "Please do not publish" });
      expect(summaryRow(state, "Evidence for the court")?.value).toEqual({ text: "police-report.pdf" });
      expect(summaryRow(state, "Evidence for the court")?.actions.items[0].href).toBe("/courtconsiderationdocuments?change=1");
    });

    it("should show no text or evidence row when the answer is None, whatever was held before", () => {
      const state = ownNameJourney();
      state.answers.courtconsideration_textarea_1 = "Typed before choosing No";
      state.uploads = { ...state.uploads, [EVIDENCE_FIELD]: [EVIDENCE_FILE] };

      const labels = summaryLabels(state);

      expect(labels).toContain("Anything for the court to consider");
      expect(labels).not.toContain("What you want the court to consider");
      expect(labels).not.toContain("Evidence for the court");
    });

    function summaryRow(state: JourneyState, label: string) {
      return answerGroups(state, VALUES_COPY)
        .flatMap((group) => group.rows)
        .find((row) => row.key.text === label);
    }

    function summaryLabels(state: JourneyState): string[] {
      return answerGroups(state, VALUES_COPY).flatMap((group) => group.rows.map((row) => row.key.text));
    }
  });

  it("should send the citizen back to /courtconsideration when only its explanation is left", () => {
    const state = ownNameJourney();
    delete state.answers.courtconsideration_checkboxes_1;
    state.answers.courtconsideration_textarea_1 = "A leftover explanation";

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/courtconsideration" });
  });

  it("should not send an explanation the answer No has cleared, so payment start clears it from the draft", () => {
    const state = ownNameJourney();
    state.answers.courtconsideration_textarea_1 = "Typed before choosing No";

    expect(onRouteAnswers(state).courtconsideration_textarea_1).toBeUndefined();
    expect(onRouteAnswers(state).courtconsideration_checkboxes_1).toEqual(["None"]);
  });

  function withReason(state: JourneyState): JourneyState {
    return {
      ...state,
      answers: { ...state.answers, courtconsideration_checkboxes_1: ["NonPublication"], courtconsideration_textarea_1: "Please do not publish" }
    };
  }
});

describe("the minor through the citizenship chain", () => {
  const CHAIN_END = "/onbehalfofminordeclaration";

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should go from /ajnationality through /parentstatusatbirth to the minor's declaration for a minor born in England in 2015", () => {
    const state = minorChainJourney({ placeofbirth_select_1: "England", parentstatusatbirth_radios_1: "Yes" });

    expect(chainFrom(state)).toEqual(["/ajnationality", "/naturalisation", "/placeofbirth", "/parentstatusatbirth", "/citizenshipsection", CHAIN_END]);
    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: CHAIN_END });
  });

  it("should ask the parent's status of a minor born in Gibraltar, a territory, after 2002", () => {
    const state = minorChainJourney({ placeofbirth_select_1: "Gibraltar", parentstatusatbirth_radios_1: "No" });

    expect(chainFrom(state)).toEqual(["/ajnationality", "/naturalisation", "/placeofbirth", "/parentstatusatbirth", "/citizenshipsection", CHAIN_END]);
  });

  it("should reach /cannot-use-this-service for a minor born outside every recognised category", () => {
    const state = minorChainJourney({ placeofbirth_select_1: "France" });

    expect(chainFrom(state)).toEqual(["/ajnationality", "/naturalisation", "/placeofbirth", "/cannot-use-this-service", "/citizenshipsection", CHAIN_END]);
  });

  it("should go straight to the section for a minor holding a naturalisation certificate", () => {
    const state = minorChainJourney({ naturalisation_radios_1: "Yes" });

    expect(chainFrom(state)).toEqual(["/ajnationality", "/naturalisation", "/citizenshipsection", CHAIN_END]);
  });

  it("should go to /cannot-use-this-service from /ajnationality when the minor's nationality is none of these", () => {
    const state = minorChainJourney({ ajnationality_radios_1: "None of these" });

    expect(chainFrom(state)).toEqual(["/ajnationality", "/cannot-use-this-service", "/citizenshipsection", CHAIN_END]);
  });

  it("should never ask a minor /dateofbirth or /britishcitizen on any of those routes", () => {
    const states = [
      minorChainJourney({ placeofbirth_select_1: "England", parentstatusatbirth_radios_1: "Yes" }),
      minorChainJourney({ placeofbirth_select_1: "Jamaica", parentstatusatbirth_radios_1: "Yes" }),
      minorChainJourney({ placeofbirth_select_1: "France" })
    ];

    for (const state of states) {
      expect(chainFrom(state)).not.toContain("/dateofbirth");
      expect(chainFrom(state)).not.toContain("/britishcitizen");
    }
  });

  it("should still ask an adult /dateofbirth after /placeofbirth", () => {
    const state = ownNameJourney();
    state.answers = { ...state.answers, naturalisation_radios_1: "No", placeofbirth_select_1: "England" };

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/dateofbirth" });
  });
});

describe("unstoredEvidencePage", () => {
  it("should name the upload page when a file held for it on the route has no document id", () => {
    const state = ownNameJourney();
    state.uploads = { [UPLOAD_FIELD]: [{ ...STORED_FILE, documentId: undefined }] };

    expect(unstoredEvidencePage(state)).toBe("/ajuploadsupporting");
  });

  it("should pass when every held file on the route has been stored", () => {
    const state = ownNameJourney();
    state.uploads = { [UPLOAD_FIELD]: [STORED_FILE, { ...STORED_FILE, id: "2", documentId: "doc-2" }] };

    expect(unstoredEvidencePage(state)).toBeNull();
  });

  it("should count an empty document id as unstored", () => {
    const state = ownNameJourney();
    state.uploads = { [UPLOAD_FIELD]: [{ ...STORED_FILE, documentId: "" }] };

    expect(unstoredEvidencePage(state)).toBe("/ajuploadsupporting");
  });

  it("should ignore an unstored file held for a page the route no longer reaches", () => {
    const state = ownNameJourney();
    delete state.answers.ajnationality_radios_1;
    state.uploads = { [UPLOAD_FIELD]: [{ ...STORED_FILE, documentId: undefined }] };

    expect(unstoredEvidencePage(state)).toBeNull();
  });

  it("should pass when the route reaches no upload page", () => {
    const state = emptyJourney();
    state.answers.journeytype_radios_1 = "Adult";

    expect(unstoredEvidencePage(state)).toBeNull();
  });
});

describe("onRouteUploads", () => {
  it("should keep the files held for an upload page the route reaches", () => {
    const state = ownNameJourney();
    state.uploads = { [UPLOAD_FIELD]: [{ ...STORED_FILE, documentId: undefined }] };

    expect(onRouteUploads(state)).toEqual({ [UPLOAD_FIELD]: [{ ...STORED_FILE, documentId: undefined }] });
  });

  it("should drop the files held for an upload page the route no longer reaches", () => {
    const state = ownNameJourney();
    delete state.answers.ajnationality_radios_1;
    state.uploads = { [UPLOAD_FIELD]: [STORED_FILE] };

    expect(onRouteUploads(state)).toEqual({});
  });

  it("should record no files for a journey that holds none", () => {
    const state = ownNameJourney();
    delete state.uploads;

    expect(onRouteUploads(state)).toEqual({});
  });
});

describe("answerGroups", () => {
  it("should list the answers in journey order, following the route the answers imply", () => {
    const groups = answerGroups(ownNameJourney(), COPY);

    expect(groups.flatMap((group) => group.rows).map((row) => row.key.text)).toEqual([
      "Adult or minor",
      "Own name",
      "New forenames",
      "New middle names (optional)",
      "New surname",
      "Old forenames",
      "Old middle names (optional)",
      "Old surname",
      "Address",
      "Marital status",
      "Nationality",
      "Naturalisation",
      "Act section",
      "Documents",
      // "Tell us more" was cleared by "No, there is nothing else", so it has no row.
      "Anything for the court to consider",
      "Declaration that the information given is true",
      "Email address for correspondence",
      "Contact number"
    ]);
  });

  it("should show what the citizen wants the court to consider when a reason is ticked", () => {
    const state = ownNameJourney();
    state.answers.courtconsideration_checkboxes_1 = ["NonPublication"];
    state.answers.courtconsideration_textarea_1 = "Please do not publish";

    const labels = answerGroups(state, COPY)
      .flatMap((group) => group.rows)
      .map((row) => row.key.text);

    expect(labels).toEqual(expect.arrayContaining(["Anything for the court to consider", "What you want the court to consider"]));
  });

  it("should leave out questions from a branch the applicant abandoned", () => {
    // Answers are kept when a branch is abandoned, so an applicant who switches back finds them
    // intact. The summary must still show only the route now being taken.
    const state = ownNameJourney();
    state.answers.journeytype_radios_1 = "Minor";

    const labels = answerGroups(state, COPY).flatMap((group) => group.rows.map((row) => row.key.text));

    expect(labels).toEqual(["Adult or minor"]);
  });

  it("should link each row back to the page that asked it, marked as a change", () => {
    const groups = answerGroups(ownNameJourney(), COPY);
    const row = groups.flatMap((group) => group.rows).find((candidate) => candidate.key.text === "New surname");

    expect(row?.actions.items).toEqual([{ href: "/ajnewname?change=1", text: "Change", visuallyHiddenText: "Your answer for New surname" }]);
  });

  it("should head a group only where the captured summary has an h2", () => {
    const groups = answerGroups(ownNameJourney(), COPY);

    expect(groups.map((group) => group.heading)).toContain("New name in full");
    expect(groups.filter((group) => group.heading === null).length).toBeGreaterThan(0);
  });

  it("should show an unanswered optional field as not provided, so a blank middle name is confirmable", () => {
    const state = ownNameJourney();
    delete state.answers.ajnewname_text_2;

    const row = rowFor(state, "New middle names (optional)");

    expect(row?.value.text).toBe("Not provided");
  });

  it("should render an address as its parts in postal order, skipping the blank ones", () => {
    expect(rowFor(ownNameJourney(), "Address")?.value.text).toBe("1 Example Street, Exampleton, AA1 1AA, United Kingdom");
  });

  it("should render a ticked declaration as confirmed rather than repeating the legal sentence", () => {
    expect(rowFor(ownNameJourney(), "Declaration that the information given is true")?.value.text).toBe("Confirmed");
  });

  it("should render a declaration ticked as a bare value, which is what a single checkbox posts", () => {
    // A single ticked box arrives as a string, not a list. Reading it as a list showed the applicant the
    // whole legal sentence back in the summary.
    const state = ownNameJourney();
    state.answers.ajconsent_checkboxes_1 = "By ticking this box, I declare that all the information provided is true and documents provided are genuine";

    expect(rowFor(state, "Declaration that the information given is true")?.value.text).toBe("Confirmed");
  });

  it("should render a date with the month named in the applicant's language", () => {
    const state = ownNameJourney();
    state.answers.naturalisation_radios_1 = "No";
    state.answers.placeofbirth_select_1 = "United Kingdom";
    state.answers.dateofbirth_date_1 = { day: "3", month: "5", year: "1990" };
    state.answers.parentstatusatbirth_radios_1 = "Yes";

    expect(rowFor(state, "Date of birth")?.value.text).toBe("3 May 1990");
  });

  it("should list the files held for an upload page, which are not answers", () => {
    expect(rowFor(ownNameJourney(), "Documents")?.value.text).toBe("birth-certificate.pdf");
  });

  it("should show the derived section, because it is part of what will be recorded (NAT-2)", () => {
    const row = rowFor(ownNameJourney(), "Act section");

    expect(row?.value.text).toBe("Section 6 (1)");
    // Changing a derived answer means re-answering the questions it was derived from, so the link goes
    // to the first of them rather than to the page that displays the result.
    expect(row?.actions.items[0].href).toBe("/naturalisation?change=1");
  });

  it("should say an undetermined section will be checked rather than showing an empty row", () => {
    const state = ownNameJourney();
    state.citizenship = { section: null, provenance: "awaiting-caseworker" };

    expect(rowFor(state, "Act section")?.value.text).toBe("To be checked by a caseworker");
  });

  it("should show nothing at all for a journey that has not started", () => {
    expect(answerGroups(emptyJourney(), COPY)).toEqual([]);
  });
});

function rowFor(state: JourneyState, label: string) {
  return answerGroups(state, COPY)
    .flatMap((group) => group.rows)
    .find((row) => row.key.text === label);
}

/**
 * A complete adult own-name journey, taking the shortest citizenship route: an applicant holding a
 * certificate of naturalisation is not asked where or when they were born.
 */
describe("onRouteAnswers", () => {
  it("should drop an abandoned branch's answers, so nothing is submitted that the summary did not show", () => {
    const state = ownNameJourney();
    // The applicant answered "No" to `/naturalisation` first, gave a country and a date of birth, then
    // followed a change link and answered "Yes" — which routes straight past both questions. The answers
    // stay in the session on purpose, so switching back does not lose them.
    state.answers.placeofbirth_select_1 = "Russia";
    state.answers.dateofbirth_date_1 = { day: "3", month: "6", year: "1990" };

    const submitted = onRouteAnswers(state);

    expect(submitted.placeofbirth_select_1).toBeUndefined();
    expect(submitted.dateofbirth_date_1).toBeUndefined();
    expect(submitted.naturalisation_radios_1).toBe("Yes");
  });

  it("should carry exactly the fields the summary put rows against", () => {
    const state = ownNameJourney();
    state.answers.placeofbirth_select_1 = "Russia";

    const rows = answerGroups(state, COPY).flatMap((group) => group.rows.map((row) => row.key.text));
    const submitted = Object.keys(onRouteAnswers(state)).map((field) => COPY.rows[field]);

    // The derived citizenship row is not an answer, so it has no field to project — everything else must
    // match, or the applicant is confirming one set of details and filing another.
    expect(submitted.sort()).toEqual(
      rows.filter((row) => row !== COPY.rows[CITIZENSHIP_SECTION_ROW] && row !== COPY.rows.ajuploadsupporting_multiupload_1).sort()
    );
  });
});

describe("the legal-representative and on-behalf branches", () => {
  const OWN_NAME_PAGES = [
    "/journeytype",
    "/ajnewname",
    "/ajoldname",
    "/applicantsaddress",
    "/ajcurrentstatus",
    "/ajnationality",
    "/naturalisation",
    "/ajuploadsupporting",
    "/courtconsideration",
    "/ajconsent",
    "/submittersemailaddress",
    "/contacttelephonenumber"
  ];

  it.each([
    ["legal-representative", legalRepJourney, ["/ajyourself", "/legalrepresentative"]],
    ["on-behalf", onBehalfJourney, ["/ajyourself", "/consentlettertolodgeonbehalfofanadult", "/legalrepresentative"]]
  ])("should complete the %s branch to check your answers with its pages in route order", (_branch, journey, branchPages) => {
    const state = journey();

    expect(journeyStatus(state)).toEqual({ complete: true, nextPage: null });
    expect(routePages(state)).toEqual([OWN_NAME_PAGES[0], ...branchPages, ...OWN_NAME_PAGES.slice(1)]);
  });

  it.each([
    ["legal-representative", legalRepJourney],
    ["on-behalf", onBehalfJourney]
  ])("should submit the three Your details answers on the %s branch", (_branch, journey) => {
    const submitted = onRouteAnswers(journey());

    expect(YOUR_DETAILS.map((field) => submitted[field] !== undefined)).toEqual([true, true, true]);
  });

  it("should never put the consent letter in the answers, since it is an upload", () => {
    expect(onRouteAnswers(onBehalfJourney())[CONSENT_FIELD]).toBeUndefined();
  });

  it("should drop the Your details answers once /ajyourself is changed to own name", () => {
    const state = onBehalfJourney();
    state.answers.ajyourself_radios_1 = "Yes, I am changing my own name";

    const submitted = onRouteAnswers(state);

    expect(YOUR_DETAILS.filter((field) => submitted[field] !== undefined)).toEqual([]);
    expect(journeyStatus(state)).toEqual({ complete: true, nextPage: null });
  });

  it("should report an on-behalf journey with no consent letter held incomplete at the consent letter page", () => {
    const state = onBehalfJourney();
    delete state.uploads?.[CONSENT_FIELD];

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/consentlettertolodgeonbehalfofanadult" });
  });

  it("should block an unstored consent letter, naming its page, when the supporting documents are stored", () => {
    const state = onBehalfJourney();
    state.uploads = { ...state.uploads, [CONSENT_FIELD]: [{ ...CONSENT_FILE, documentId: undefined }] };

    expect(submissionBlocker(state)).toEqual({ kind: "unstored-evidence", page: "/consentlettertolodgeonbehalfofanadult" });
  });

  it("should not block on an unstored consent letter left over after switching /ajyourself to own name", () => {
    const state = onBehalfJourney();
    state.answers.ajyourself_radios_1 = "Yes, I am changing my own name";
    state.uploads = { ...state.uploads, [CONSENT_FIELD]: [{ ...CONSENT_FILE, documentId: undefined }] };

    expect(submissionBlocker(state)).toBeNull();
    expect(onRouteUploads(state)[CONSENT_FIELD]).toBeUndefined();
  });

  it("should pass both branches through to payment when every held file is stored", () => {
    expect(submissionBlocker(legalRepJourney())).toBeNull();
    expect(submissionBlocker(onBehalfJourney())).toBeNull();
  });
});

describe("the complete minor journey", () => {
  const MINOR_PAGES = [
    "/journeytype",
    "/parentsdetails",
    "/minorsnewname",
    "/minorsoldname",
    "/minorsmaritalstatus",
    "/minorsdateofbirthandstatus",
    "/ajnationality",
    "/naturalisation",
    "/onbehalfofminordeclaration",
    "/ajuploadsupporting",
    "/courtconsideration",
    "/ajconsent",
    "/submittersemailaddress",
    "/contacttelephonenumber"
  ];
  const ADULT_PAGES = [
    "/ajyourself",
    "/consentlettertolodgeonbehalfofanadult",
    "/legalrepresentative",
    "/ajnewname",
    "/ajoldname",
    "/applicantsaddress",
    "/ajcurrentstatus",
    "/dateofbirth",
    "/britishcitizen",
    "/ajuploadsupportinginfo"
  ];
  const SECOND_PARENT = ["Second parent forenames", "Second parent middle names", "Second parent surname", "Second parent relationship"];

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should complete an under-16 minor's journey with one parent, its pages in the spec's order and no adult page", () => {
    const state = completeMinorJourney();

    expect(journeyStatus(state)).toEqual({ complete: true, nextPage: null });
    expect(submissionBlocker(state)).toBeNull();
    expect(routePages(state)).toEqual(MINOR_PAGES);
    expect(routePages(state).filter((path) => ADULT_PAGES.includes(path))).toEqual([]);
  });

  it("should give the minor summary's rows in the spec's order, under its headings", () => {
    const groups = answerGroups(completeMinorJourney(), COPY);

    expect(groups.map((group) => [group.heading, group.rows.map((row) => row.key.text)])).toEqual([
      [null, ["Adult or minor"]],
      ["Parent", ["Parent forenames", "Parent middle names", "Parent surname", "Relationship", "Parent address", "More than one parent"]],
      ["Minor new name", ["Minor new forenames", "Minor new middle names", "Minor new surname"]],
      ["Minor old name", ["Minor old forenames", "Minor old middle names", "Minor old surname"]],
      [null, ["Minor marital status"]],
      ["Minor date of birth", ["Minor date of birth"]],
      [null, ["Nationality"]],
      [null, ["Naturalisation"]],
      [null, ["Act section"]],
      ["Minor declaration", ["Declaration made on behalf of the minor"]],
      [null, ["Documents"]],
      [null, ["Anything for the court to consider"]],
      [null, ["Declaration that the information given is true"]],
      [null, ["Email address for correspondence"]],
      [null, ["Contact number"]]
    ]);
  });

  it("should put a 16-year-old's consent letter after the date of birth", () => {
    const state = completeMinorJourney();
    state.answers.minorsdateofbirthandstatus_date_1 = { day: "1", month: "6", year: "2010" };
    state.uploads = { ...state.uploads, [MINOR_CONSENT_FIELD]: [MINOR_CONSENT_FILE] };

    const labels = answerGroups(state, COPY).flatMap((group) => group.rows.map((row) => row.key.text));

    expect(journeyStatus(state).complete).toBe(true);
    expect(labels.slice(labels.indexOf("Minor date of birth"), labels.indexOf("Minor date of birth") + 3)).toEqual([
      "Minor date of birth",
      "Minor consent letter",
      "Nationality"
    ]);
  });

  it("should show the four additional-parent rows after the parent's six when there is more than one parent", () => {
    const state = withSecondParent(completeMinorJourney());

    const groups = answerGroups(state, COPY);
    const labels = groups.flatMap((group) => group.rows.map((row) => row.key.text));

    expect(journeyStatus(state).complete).toBe(true);
    expect(labels.slice(1, 11)).toEqual([
      "Parent forenames",
      "Parent middle names",
      "Parent surname",
      "Relationship",
      "Parent address",
      "More than one parent",
      ...SECOND_PARENT
    ]);
    expect(groups.find((group) => group.heading === "Second parent")?.rows).toHaveLength(4);
    expect(onRouteAnswers(state).additionalparentdetails_text_1).toBe("Sam");
  });

  it("should drop the additional parent from the summary and the answers sent when changed back to one parent", () => {
    const state = withSecondParent(completeMinorJourney());
    state.answers.parentsdetails_radios_1 = "No";

    const labels = answerGroups(state, COPY).flatMap((group) => group.rows.map((row) => row.key.text));
    const sent = Object.keys(onRouteAnswers(state));

    expect(journeyStatus(state).complete).toBe(true);
    expect(labels.filter((label) => SECOND_PARENT.includes(label))).toEqual([]);
    expect(sent.filter((field) => field.startsWith("additionalparentdetails_"))).toEqual([]);
    expect(state.answers.additionalparentdetails_text_1).toBe("Sam");
  });

  it("should send only the minor route's answers after switching from Adult to Minor", () => {
    const state = completeMinorJourney();
    state.answers = { ...ownNameJourney().answers, ...state.answers };

    const sent = Object.keys(onRouteAnswers(state));

    expect(sent).toContain("minorsnewname_text_1");
    expect(sent.filter((field) => /^(ajyourself|ajnewname|ajoldname|applicantsaddress|ajcurrentstatus)_/.test(field))).toEqual([]);
  });

  it("should send only the adult route's answers after switching from Minor back to Adult", () => {
    const state = ownNameJourney();
    state.answers = { ...completeMinorJourney().answers, ...state.answers, journeytype_radios_1: "Adult" };

    const sent = Object.keys(onRouteAnswers(state));

    expect(sent).toContain("ajnewname_text_1");
    expect(sent.filter((field) => /^(parentsdetails|minors|onbehalfofminordeclaration)/.test(field))).toEqual([]);
  });
});

/** The citizenship chain: the pages from `/ajnationality` to the minor's declaration, by following each page's `next`. */
function chainFrom(state: JourneyState): string[] {
  const paths: string[] = [];
  let path: string | undefined = "/ajnationality";
  while (path) {
    paths.push(path);
    if (path === "/onbehalfofminordeclaration") break;
    path = pageForPath(path)?.next(state.answers);
  }
  return paths;
}

/** An under-16 minor (born 1 June 2015) with the citizenship chain answered as `answers` says, otherwise British and not naturalised. */
function minorChainJourney(answers: JourneyState["answers"]): JourneyState {
  const state = minorJourney("2015");
  return {
    ...state,
    answers: { ...state.answers, naturalisation_radios_1: "No", ...answers },
    uploads: {}
  };
}

/** The pages the summary links back to, in order: one per page on the route that recorded something. */
function routePages(state: JourneyState): string[] {
  const hrefs = answerGroups(state, COPY).flatMap((group) => group.rows.map((row) => row.actions.items[0].href.replace("?change=1", "")));
  // The derived section links to `/naturalisation`, which already has a row, so de-duplicating drops it.
  return [...new Set(hrefs)];
}

function legalRepJourney(): JourneyState {
  const state = ownNameJourney();
  return {
    ...state,
    answers: {
      ...state.answers,
      ajyourself_radios_1: LEGAL_REPRESENTATIVE,
      legalrepresentative_text_1: "Robin Counsel",
      legalrepresentative_email_1: "rep@example.com",
      legalrepresentative_address_1: { address_line_one: "2 Chambers Row", city: "Exampleton", postcode: "AA2 2AA", country: "United Kingdom" }
    }
  };
}

function onBehalfJourney(): JourneyState {
  const state = legalRepJourney();
  return {
    ...state,
    answers: { ...state.answers, ajyourself_radios_1: ON_BEHALF },
    uploads: { ...state.uploads, [CONSENT_FIELD]: [CONSENT_FILE] }
  };
}

function ownNameJourney(): JourneyState {
  return {
    answers: {
      journeytype_radios_1: "Adult",
      ajyourself_radios_1: "Yes, I am changing my own name",
      ajnewname_text_1: "Alex",
      ajnewname_text_2: "Ada",
      ajnewname_text_3: "Sample",
      ajoldname_text_1: "Alexis",
      ajoldname_text_2: "Ada",
      ajoldname_text_3: "Older",
      applicantsaddress_address_1: {
        address_line_one: "1 Example Street",
        city: "Exampleton",
        postcode: "AA1 1AA",
        country: "United Kingdom"
      },
      ajcurrentstatus_radios_1: "Widowed",
      ajnationality_radios_1: "British citizen",
      naturalisation_radios_1: "Yes",
      courtconsideration_checkboxes_1: ["None"],
      ajconsent_checkboxes_1: ["By ticking this box, I declare that all the information provided is true and documents provided are genuine"],
      submittersemailaddress_email_1: "applicant@example.com",
      contacttelephonenumber_number_1: "01632 960001"
    },
    visited: [],
    uploads: {
      [UPLOAD_FIELD]: [STORED_FILE]
    },
    citizenship: { section: "Section 6 (1)", provenance: "derived" }
  };
}

function marriedMinorJourney(): JourneyState {
  return {
    answers: {
      journeytype_radios_1: "Minor",
      parentsdetails_text_5: "Jo",
      parentsdetails_text_4: "Parent",
      parentsdetails_text_2: "Mother",
      parentsdetails_address_1: {
        address_line_one: "1 Example Street",
        city: "Exampleton",
        postcode: "AA1 1AA",
        country: "United Kingdom"
      },
      parentsdetails_radios_1: "No",
      minorsnewname_text_1: "Ada",
      minorsnewname_text_3: "Sample",
      minorsoldname_text_1: "Augusta",
      minorsoldname_text_3: "Byron",
      minorsmaritalstatus_radios_1: "Yes"
    },
    visited: [],
    uploads: {},
    citizenship: { section: "Section 6 (1)", provenance: "derived" }
  };
}

/** A minor born on 1 June of `year`, with answers up to the citizenship section and a stored consent letter. */
function minorJourney(year: string): JourneyState {
  const state = marriedMinorJourney();
  return {
    ...state,
    answers: {
      ...state.answers,
      minorsmaritalstatus_radios_1: "No",
      minorsdateofbirthandstatus_date_1: { day: "1", month: "6", year },
      ajnationality_radios_1: "British citizen",
      naturalisation_radios_1: "Yes"
    },
    uploads: { [MINOR_CONSENT_FIELD]: [MINOR_CONSENT_FILE] }
  };
}

/** A complete under-16 minor journey (born 1 June 2015) with one parent, holding a naturalisation certificate. */
function completeMinorJourney(): JourneyState {
  const state = minorJourney("2015");
  return {
    ...state,
    answers: {
      ...state.answers,
      parentsdetails_text_6: "",
      minorsnewname_text_2: "",
      minorsoldname_text_2: "",
      onbehalfofminordeclaration_checkboxes_1: [ONBEHALFOFMINOR_DECLARATION],
      courtconsideration_checkboxes_1: ["None"],
      ajconsent_checkboxes_1: [AJCONSENT_DECLARATION],
      submittersemailaddress_email_1: "parent@example.com",
      contacttelephonenumber_number_1: "01632 960001"
    },
    uploads: { [UPLOAD_FIELD]: [STORED_FILE] }
  };
}

function withSecondParent(state: JourneyState): JourneyState {
  return {
    ...state,
    answers: {
      ...state.answers,
      parentsdetails_radios_1: "Yes",
      additionalparentdetails_text_1: "Sam",
      additionalparentdetails_text_2: "",
      additionalparentdetails_text_3: "Parent",
      additionalparentdetails_text_4: "Father"
    }
  };
}
