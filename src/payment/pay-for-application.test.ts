import { createDraft, deleteDocument, getDraft, saveDraft, startPayment } from "@hmcts/deed-poll-api-client";
import { AJCONSENT_DECLARATION, emptyJourney, getJourney, type JourneyState, ONBEHALFOFMINOR_DECLARATION } from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { payForJourney } from "./pay-for-application.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({
  createDraft: vi.fn(),
  deleteDocument: vi.fn(),
  getDraft: vi.fn(),
  saveDraft: vi.fn(),
  startPayment: vi.fn()
}));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const TOKEN = "citizen-token";
const NEXT_URL = "https://card.test/pay/RC-1";
const ENV = { ...process.env };
const MINOR_CONSENT_FIELD = "minorsconsentletter_multiupload_1";
const MINOR_CONSENT_FILE = { id: "doc-3", documentId: "doc-3", name: "minor-consent.pdf", mimeType: "application/pdf", size: 1024 };
const COURT_EVIDENCE_FIELD = "courtconsiderationdocuments_multiupload_1";
const COURT_EVIDENCE_FILE = { id: "doc-4", documentId: "doc-4", name: "police-report.pdf", mimeType: "application/pdf", size: 1024 };

describe("payForJourney", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    // Stated rather than defaulted: the destination is checked against the approved origins.
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.test";
    vi.mocked(createDraft).mockResolvedValue({ ok: true, data: draft() });
    vi.mocked(deleteDocument).mockResolvedValue({ ok: true, data: undefined });
    vi.mocked(startPayment).mockResolvedValue({ ok: true, data: { nextUrl: NEXT_URL, state: "created", amountPence: 4200 } });
  });

  afterEach(() => {
    process.env = { ...ENV };
  });

  it("should start the payment for the session's draft with the citizen's bearer, and hand back where to send the browser", async () => {
    const session = sessionWith({ ...completeJourney(), applicationId: "app-1" });

    const outcome = await payForJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
    expect(startPayment).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
    expect(createDraft).not.toHaveBeenCalled();
  });

  it("should record when the citizen is sent to the card page, which bounds a timed-out return from it", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_800_000_000_000);
    const session = sessionWith({ ...completeJourney(), applicationId: "app-1" });

    await payForJourney(session, CONFIG);

    expect(getJourney(session).paymentHandedOver).toEqual({ applicationId: "app-1", at: 1_800_000_000 });
    vi.useRealTimers();
  });

  it.each([
    ["an already-paid draft", { ok: true, data: { nextUrl: null, state: "success", amountPence: 4200 } }],
    ["a destination outside the approved origins", { ok: true, data: { nextUrl: "https://elsewhere.test/pay", state: "created", amountPence: 4200 } }],
    ["a payment the api could not start", { ok: false, error: { kind: "unavailable", status: 503, message: "down" } }]
  ] as const)("should record no hand-over for %s, since the browser is not sent to the card page", async (_case, answer) => {
    vi.mocked(startPayment).mockResolvedValue(answer as Awaited<ReturnType<typeof startPayment>>);
    const session = sessionWith({ ...completeJourney(), applicationId: "app-1" });

    await payForJourney(session, CONFIG, { error: vi.fn() });

    expect(getJourney(session).paymentHandedOver).toBeUndefined();
  });

  it("should create the draft first when the journey has none, and keep its id on the session", async () => {
    const state = completeJourney();
    const session = sessionWith(state);

    await payForJourney(session, CONFIG);

    expect(createDraft).toHaveBeenCalledWith({ answers: state.answers, citizenship: state.citizenship }, TOKEN, CONFIG);
    expect(getJourney(session).applicationId).toBe("app-1");
    expect(startPayment).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
  });

  it("should drop a hand-over marker left with no draft when it creates one, even if the payment then cannot start", async () => {
    vi.mocked(startPayment).mockResolvedValue({ ok: false, error: { kind: "unavailable", status: 503, message: "down" } });
    const session = sessionWith({ ...completeJourney(), paymentHandedOver: { applicationId: "app-1", at: 1 } });

    await payForJourney(session, CONFIG, { error: vi.fn() });

    expect(getJourney(session).applicationId).toBe("app-1");
    expect(getJourney(session).paymentHandedOver).toBeUndefined();
  });

  it("should never submit: the return route submits once the payment has succeeded", async () => {
    const session = sessionWith({ ...completeJourney(), applicationId: "app-1" });

    await payForJourney(session, CONFIG);

    expect(getJourney(session).reference).toBeUndefined();
  });

  it("should clear answers from an abandoned branch out of the draft before starting the payment", async () => {
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: { ...draft(), revision: 4 } });
    vi.mocked(saveDraft).mockResolvedValue({ ok: true, data: draft() });
    const state = completeJourney();
    state.answers.legalrepresentative_email_1 = "abandoned@example.com";

    await payForJourney(sessionWith({ ...state, applicationId: "app-1" }), CONFIG);

    const saved = vi.mocked(saveDraft).mock.calls[0][1];
    expect(saved).toMatchObject({ revision: 4, answers: { legalrepresentative_email_1: null } });
    expect(vi.mocked(saveDraft).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startPayment).mock.invocationCallOrder[0]);
  });

  it("should refuse an incomplete journey without calling the api", async () => {
    const outcome = await payForJourney(sessionWith({ ...emptyJourney(), answers: {}, visited: [] }), CONFIG);

    expect(outcome.status).toBe("blocked");
    expect(startPayment).not.toHaveBeenCalled();
  });

  it("should refuse evidence the api has not stored without calling the api: no draft, no payment", async () => {
    const state = completeJourney();
    state.uploads = { ajuploadsupporting_multiupload_1: [{ id: "1", name: "certificate.pdf", mimeType: "application/pdf", size: 2048 }] };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "blocked", blocker: { kind: "unstored-evidence", page: "/ajuploadsupporting" } });
    expect(createDraft).not.toHaveBeenCalled();
    expect(getDraft).not.toHaveBeenCalled();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(startPayment).not.toHaveBeenCalled();
  });

  it("should drop files held for an abandoned branch before paying, so the submit path's check does not refuse them", async () => {
    const state = completeJourney();
    state.uploads = {
      ...state.uploads,
      consentlettertolodgeonbehalfofanadult_multiupload_1: [{ id: "2", name: "letter.pdf", mimeType: "application/pdf", size: 1 }]
    };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome.status).toBe("redirect");
    expect(Object.keys(state.uploads ?? {})).toEqual(["ajuploadsupporting_multiupload_1"]);
  });

  it("should report a journey already submitted rather than start another payment", async () => {
    const outcome = await payForJourney(sessionWith({ ...completeJourney(), applicationId: "app-1", reference: "KBDP2026-000123" }), CONFIG);

    expect(outcome).toEqual({ status: "submitted" });
    expect(startPayment).not.toHaveBeenCalled();
  });

  it("should send an already-paid draft to its return route, which submits it", async () => {
    vi.mocked(startPayment).mockResolvedValue({ ok: true, data: { nextUrl: null, state: "success", amountPence: 4200 } });

    const outcome = await payForJourney(sessionWith({ ...completeJourney(), applicationId: "app-1" }), CONFIG);

    expect(outcome).toEqual({ status: "already-paid", applicationId: "app-1" });
  });

  it("should report the api being unable to take a payment as unavailable", async () => {
    vi.mocked(startPayment).mockResolvedValue({ ok: false, error: { kind: "unavailable", status: 503, message: "pay is down" } });

    const outcome = await payForJourney(sessionWith({ ...completeJourney(), applicationId: "app-1" }), CONFIG);

    expect(outcome).toEqual({ status: "unavailable" });
  });

  it("should report a draft the api does not find as not-found, so the citizen goes back to check their answers", async () => {
    vi.mocked(startPayment).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "no draft" } });

    const outcome = await payForJourney(sessionWith({ ...completeJourney(), applicationId: "app-1" }), CONFIG);

    expect(outcome).toEqual({ status: "not-found" });
  });

  it("should report any other failure as the kind of failure it was", async () => {
    vi.mocked(startPayment).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "slow" } });

    const outcome = await payForJourney(sessionWith({ ...completeJourney(), applicationId: "app-1" }), CONFIG);

    expect(outcome).toEqual({ status: "failed", error: { kind: "timeout", message: "slow" } });
  });

  it("should report the api refusing to start a payment for a draft that would not become a case as a validation failure", async () => {
    const refusal = {
      kind: "validation",
      status: 400,
      message: "deed-poll-api answered 400",
      fieldErrors: [{ field: "legalrepresentative_email_1", message: "required" }]
    } as const;
    vi.mocked(startPayment).mockResolvedValue({ ok: false, error: refusal });
    const session = sessionWith({ ...completeJourney(), applicationId: "app-1" });

    const outcome = await payForJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "failed", error: refusal });
    expect(getJourney(session).paymentHandedOver).toBeUndefined();
  });

  it.each([
    ["legal-representative", "No, I am a legal representative changing a client's name", {}],
    [
      "on-behalf",
      "No, I am completing this form on behalf of someone else, who is unable to complete the form",
      { consentlettertolodgeonbehalfofanadult_multiupload_1: [{ id: "2", name: "consent.pdf", mimeType: "application/pdf", size: 1024, documentId: "doc-2" }] }
    ]
  ])("should start the payment on the %s branch once every held file is stored", async (_branch, ajyourself, consent) => {
    const state = completeJourney();
    state.answers = {
      ...state.answers,
      ajyourself_radios_1: ajyourself,
      legalrepresentative_text_1: "Robin Counsel",
      legalrepresentative_email_1: "rep@example.com",
      legalrepresentative_address_1: { address_line_one: "2 Chambers Row", city: "Exampleton", postcode: "AA2 2AA", country: "United Kingdom" }
    };
    state.uploads = { ...state.uploads, ...consent };

    const outcome = await payForJourney(sessionWith({ ...state, applicationId: "app-1" }), CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
    expect(startPayment).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
  });

  it("should not call the api without a signed-in citizen", async () => {
    const session = { deedPollJourney: { ...completeJourney(), applicationId: "app-1" } } as unknown as Session;

    const outcome = await payForJourney(session, CONFIG);

    expect(outcome).toMatchObject({ status: "failed", error: { kind: "unauthorized" } });
    expect(startPayment).not.toHaveBeenCalled();
  });

  it("should delete an abandoned branch's stored files at the api before starting the payment, so they are not filed", async () => {
    const abandoned = {
      consentlettertolodgeonbehalfofanadult_multiupload_1: [{ id: "doc-2", documentId: "doc-2", name: "letter.pdf", mimeType: "application/pdf", size: 1 }]
    };
    const state = { ...completeJourney(), applicationId: "app-1" };
    state.uploads = { ...state.uploads, ...abandoned };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
    expect(deleteDocument).toHaveBeenCalledTimes(1);
    expect(deleteDocument).toHaveBeenCalledWith("app-1", "doc-2", TOKEN, CONFIG);
    expect(vi.mocked(deleteDocument).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startPayment).mock.invocationCallOrder[0] ?? 0);
    expect(Object.keys(state.uploads ?? {})).toEqual(["ajuploadsupporting_multiupload_1"]);
  });

  it("should delete the court-consideration evidence at the api before paying when the answer was changed to None", async () => {
    const state = { ...completeJourney(), applicationId: "app-1" };
    state.uploads = { ...state.uploads, [COURT_EVIDENCE_FIELD]: [COURT_EVIDENCE_FILE] };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
    expect(deleteDocument).toHaveBeenCalledTimes(1);
    expect(deleteDocument).toHaveBeenCalledWith("app-1", "doc-4", TOKEN, CONFIG);
    expect(vi.mocked(deleteDocument).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startPayment).mock.invocationCallOrder[0] ?? 0);
    expect(state.uploads?.[COURT_EVIDENCE_FIELD]).toBeUndefined();
  });

  it("should keep the court-consideration evidence when a reason is ticked", async () => {
    const state = { ...completeJourney(), applicationId: "app-1" };
    state.answers = { ...state.answers, courtconsideration_checkboxes_1: ["NonPublication"], courtconsideration_textarea_1: "Please do not publish" };
    state.uploads = { ...state.uploads, [COURT_EVIDENCE_FIELD]: [COURT_EVIDENCE_FILE] };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
    expect(deleteDocument).not.toHaveBeenCalled();
    expect(state.uploads?.[COURT_EVIDENCE_FIELD]).toEqual([COURT_EVIDENCE_FILE]);
  });

  it("should count an abandoned file the api no longer holds as deleted", async () => {
    vi.mocked(deleteDocument).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "gone" } });
    const state = { ...completeJourney(), applicationId: "app-1" };
    state.uploads = {
      ...state.uploads,
      consentlettertolodgeonbehalfofanadult_multiupload_1: [{ id: "doc-2", documentId: "doc-2", name: "letter.pdf", mimeType: "application/pdf", size: 1 }]
    };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
  });

  it("should not start the payment, and keep the abandoned file listed, when the api cannot delete it", async () => {
    vi.mocked(deleteDocument).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });
    const abandoned = {
      consentlettertolodgeonbehalfofanadult_multiupload_1: [{ id: "doc-2", documentId: "doc-2", name: "letter.pdf", mimeType: "application/pdf", size: 1 }]
    };
    const state = { ...completeJourney(), applicationId: "app-1" };
    state.uploads = { ...state.uploads, ...abandoned };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "unavailable" });
    expect(startPayment).not.toHaveBeenCalled();
    expect(state.uploads).toMatchObject(abandoned);
  });

  it("should refuse a destination outside the approved origins, logging the origin and never the URL", async () => {
    vi.mocked(startPayment).mockResolvedValue({ ok: true, data: { nextUrl: "https://card.test.evil.example/pay/RC-1", state: "created", amountPence: 4200 } });
    const logger = { error: vi.fn() };

    const outcome = await payForJourney(sessionWith({ ...completeJourney(), applicationId: "app-1" }), CONFIG, logger);

    expect(outcome).toMatchObject({ status: "failed", error: { kind: "invalid-response" } });
    expect(logger.error).toHaveBeenCalledWith(expect.stringContaining("https://card.test.evil.example"));
    expect(logger.error).not.toHaveBeenCalledWith(expect.stringContaining("RC-1"));
  });

  it("should refuse a relative destination, which res.redirect would treat as a path on this app", async () => {
    vi.mocked(startPayment).mockResolvedValue({ ok: true, data: { nextUrl: "/confirmation", state: "created", amountPence: 4200 } });

    const outcome = await payForJourney(sessionWith({ ...completeJourney(), applicationId: "app-1" }), CONFIG, { error: vi.fn() });

    expect(outcome.status).toBe("failed");
  });
});

describe("payForJourney on a minor journey", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
    process.env.PAYMENT_REDIRECT_ORIGINS = "https://card.test";
    vi.mocked(deleteDocument).mockResolvedValue({ ok: true, data: undefined });
    vi.mocked(startPayment).mockResolvedValue({ ok: true, data: { nextUrl: NEXT_URL, state: "created", amountPence: 4200 } });
  });

  afterEach(() => {
    vi.useRealTimers();
    process.env = { ...ENV };
  });

  it("should start the payment for an under-16 minor whose supporting documents are stored", async () => {
    const outcome = await payForJourney(sessionWith({ ...minorJourney("2015"), applicationId: "app-1" }), CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
    expect(startPayment).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
    expect(deleteDocument).not.toHaveBeenCalled();
  });

  it("should start the payment for a 16-year-old whose consent letter is stored, keeping the letter", async () => {
    const state = { ...minorJourney("2010"), applicationId: "app-1" };
    state.uploads = { ...state.uploads, [MINOR_CONSENT_FIELD]: [MINOR_CONSENT_FILE] };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
    expect(deleteDocument).not.toHaveBeenCalled();
    expect(state.uploads[MINOR_CONSENT_FIELD]).toEqual([MINOR_CONSENT_FILE]);
  });

  it("should not start the payment for a 16-year-old whose consent letter is not yet stored", async () => {
    const { documentId: _unstored, ...unstoredLetter } = MINOR_CONSENT_FILE;
    const state = { ...minorJourney("2010"), applicationId: "app-1" };
    state.uploads = { ...state.uploads, [MINOR_CONSENT_FIELD]: [unstoredLetter] };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "blocked", blocker: { kind: "unstored-evidence", page: "/minorsconsentletter" } });
    expect(startPayment).not.toHaveBeenCalled();
  });

  it("should delete a 15-year-old's off-route consent letter at the api before starting the payment", async () => {
    const state = { ...minorJourney("2011"), applicationId: "app-1" };
    state.uploads = { ...state.uploads, [MINOR_CONSENT_FIELD]: [MINOR_CONSENT_FILE] };

    const outcome = await payForJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "redirect", nextUrl: NEXT_URL });
    expect(deleteDocument).toHaveBeenCalledTimes(1);
    expect(deleteDocument).toHaveBeenCalledWith("app-1", "doc-3", TOKEN, CONFIG);
    expect(vi.mocked(deleteDocument).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startPayment).mock.invocationCallOrder[0] ?? 0);
    expect(Object.keys(state.uploads ?? {})).toEqual(["ajuploadsupporting_multiupload_1"]);
  });

  it("should report the api refusing a minor's payment start as a validation failure, recording no hand-over", async () => {
    const refusal = { kind: "validation", status: 400, message: "deed-poll-api answered 400", fieldErrors: [] } as const;
    vi.mocked(startPayment).mockResolvedValue({ ok: false, error: refusal });
    const session = sessionWith({ ...minorJourney("2015"), applicationId: "app-1" });

    const outcome = await payForJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "failed", error: refusal });
    expect(getJourney(session).paymentHandedOver).toBeUndefined();
  });
});

function draft() {
  return {
    id: "app-1",
    answers: {},
    progress: [],
    citizenship: null,
    revision: 1,
    createdAt: "2026-09-04T09:00:00Z",
    updatedAt: "2026-09-04T09:00:00Z",
    expiresAt: "2026-10-04T09:00:00Z"
  };
}

function sessionWith(state: JourneyState): Session {
  return { deedPollJourney: state, citizenSignIn: { citizen: { accessToken: TOKEN } } } as unknown as Session;
}

/** The shortest complete adult own-name journey: an applicant holding a naturalisation certificate. */
function completeJourney(): JourneyState {
  return {
    ...emptyJourney(),
    answers: {
      journeytype_radios_1: "Adult",
      ajyourself_radios_1: "Yes, I am changing my own name",
      ajnewname_text_1: "Alex",
      ajnewname_text_3: "Sample",
      ajoldname_text_1: "Alexis",
      ajoldname_text_3: "Older",
      applicantsaddress_address_1: { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" },
      ajcurrentstatus_radios_1: "Widowed",
      ajnationality_radios_1: "British citizen",
      naturalisation_radios_1: "Yes",
      courtconsideration_checkboxes_1: ["None"],
      ajconsent_checkboxes_1: ["By ticking this box, I declare that all the information provided is true and documents provided are genuine"],
      submittersemailaddress_email_1: "applicant@example.com",
      contacttelephonenumber_number_1: "01632 960001"
    },
    visited: [],
    // Stored, as only the future upload will make a file: these tests are about payment, not the evidence gate.
    uploads: { ajuploadsupporting_multiupload_1: [{ id: "1", name: "certificate.pdf", mimeType: "application/pdf", size: 2048, documentId: "doc-1" }] },
    citizenship: { section: "Section 6 (1)", provenance: "derived" }
  };
}

/** A complete minor journey, born 1 June of `year`, with one parent and a naturalisation certificate. */
function minorJourney(year: string): JourneyState {
  return {
    ...emptyJourney(),
    answers: {
      journeytype_radios_1: "Minor",
      parentsdetails_text_5: "Jo",
      parentsdetails_text_4: "Parent",
      parentsdetails_text_2: "Mother",
      parentsdetails_address_1: { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" },
      parentsdetails_radios_1: "No",
      minorsnewname_text_1: "Ada",
      minorsnewname_text_3: "Sample",
      minorsoldname_text_1: "Augusta",
      minorsoldname_text_3: "Byron",
      minorsmaritalstatus_radios_1: "No",
      minorsdateofbirthandstatus_date_1: { day: "1", month: "6", year },
      ajnationality_radios_1: "British citizen",
      naturalisation_radios_1: "Yes",
      onbehalfofminordeclaration_checkboxes_1: [ONBEHALFOFMINOR_DECLARATION],
      courtconsideration_checkboxes_1: ["None"],
      ajconsent_checkboxes_1: [AJCONSENT_DECLARATION],
      submittersemailaddress_email_1: "parent@example.com",
      contacttelephonenumber_number_1: "01632 960001"
    },
    visited: [],
    uploads: { ajuploadsupporting_multiupload_1: [{ id: "1", name: "certificate.pdf", mimeType: "application/pdf", size: 2048, documentId: "doc-1" }] },
    citizenship: { section: "Section 6 (1)", provenance: "derived" }
  };
}
