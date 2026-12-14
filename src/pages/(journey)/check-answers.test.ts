import { createDraft, getDraft, listDocuments, saveDraft, startPayment } from "@hmcts/deed-poll-api-client";
import { getJourney, type JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endAndLandOnTimedOut } from "../../auth/session-lifetime.js";
import { isPostedRevisionStale } from "../../journey/draft-session.js";
import { payForJourney } from "../../payment/pay-for-application.js";
import { GET, POST } from "./check-answers.js";

vi.mock("../../payment/pay-for-application.js", () => ({ payForJourney: vi.fn() }));

// Only so the unstored-evidence test can run the real `payForJourney` and prove nothing reaches the api.
vi.mock("@hmcts/deed-poll-api-client");

vi.mock("../../journey/draft-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../journey/draft-session.js")>()),
  isPostedRevisionStale: vi.fn(() => false)
}));

vi.mock("../../auth/session-lifetime.js", () => ({ endAndLandOnTimedOut: vi.fn() }));

const NEXT_URL = "https://card.payments.service.gov.uk/secure/abc";
const HELD_FILE = { id: "1", name: "certificate.pdf", mimeType: "application/pdf", size: 2048 };
const UNSTORED_MESSAGE =
  "This service cannot receive documents online yet. Your application has not been sent and no payment has been taken. Contact us to find out how to apply.";

describe("check-answers page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(payForJourney).mockResolvedValue({ status: "redirect", nextUrl: NEXT_URL });
  });

  it("should list every answer of the adult own-name journey, in the order it was asked", async () => {
    const { req, res, render } = context(completeJourney());

    await GET(req, res, vi.fn());

    expect(rows(render).map((row) => row.key.text)).toEqual([
      "Are you changing the name of an adult or a minor?",
      "Are you applying to change your own name?",
      "Applicant's new forenames",
      "Applicant's new middle names (optional)",
      "Applicant's new surname",
      "Applicant's old forenames",
      "Applicant's old middle names (optional)",
      "Applicant's old surname",
      "Applicant's address",
      "Applicant's legal marital status",
      "Applicant's nationality",
      "Certificate of naturalisation or registration",
      "Section of the British Nationality Act 1981",
      "Supporting documents",
      "Declaration that the information given is true",
      "Email address for correspondence",
      "Contact number"
    ]);
  });

  it("should label every row it shows, rather than falling back to a field name", async () => {
    const { req, res, render } = context(completeJourney());

    await GET(req, res, vi.fn());

    expect(rows(render).filter((row) => /_\d$/.test(row.key.text))).toEqual([]);
  });

  it.each([
    ["legal-representative", legalRepJourney],
    ["on-behalf", onBehalfJourney]
  ])("should label every row it shows on the %s branch, rather than falling back to a field name", async (_branch, journey) => {
    const { req, res, render } = context(journey());

    await GET(req, res, vi.fn());

    expect(rows(render).length).toBeGreaterThan(0);
    expect(rows(render).filter((row) => /_\d$/.test(row.key.text))).toEqual([]);
  });

  it("should head the representative's answers Your details, and tell the two email addresses apart (D10)", async () => {
    const { req, res, render } = context(legalRepJourney());

    await GET(req, res, vi.fn());

    const details = model(render).groups.find((group) => group.heading === "Your details");
    expect(details?.rows.map((row) => row.key.text)).toEqual(["Your full name", "Your email address, for queries about the application", "Your address"]);
    const emails = rows(render).filter((row) => /email address/i.test(row.key.text));
    expect(emails.map((row) => row.key.text)).toEqual(["Your email address, for queries about the application", "Email address for correspondence"]);
  });

  it("should show the consent letter, by file name, on the on-behalf branch", async () => {
    const { req, res, render } = context(onBehalfJourney());

    await GET(req, res, vi.fn());

    const labels = rows(render).map((row) => row.key.text);
    expect(labels.slice(1, 3)).toEqual(["Are you applying to change your own name?", "Consent letter"]);
    expect(rows(render).find((row) => row.key.text === "Consent letter")?.value.text).toBe("consent.pdf");
  });

  it("should give each row a change link back to the page that asked the question", async () => {
    const { req, res, render } = context(completeJourney());

    await GET(req, res, vi.fn());

    const surname = rows(render).find((row) => row.key.text === "Applicant's new surname");
    expect(surname?.actions.items[0]).toEqual({
      href: "/ajnewname?change=1",
      text: "Change",
      visuallyHiddenText: "Your answer for Applicant's new surname"
    });
  });

  it("should distinguish the two declarations rather than labelling both Declaration (D9)", async () => {
    const { req, res, render } = context(completeJourney());

    await GET(req, res, vi.fn());

    // The minor's declaration belongs to plan 02, so only one of the pair is on this route. What D9
    // asks for is that the two labels differ, which is a property of the copy.
    const declaration = rows(render).find((row) => row.key.text.startsWith("Declaration"));
    expect(declaration?.key.text).toBe("Declaration that the information given is true");
    expect(declaration?.key.text).not.toBe("Declaration");
  });

  it("should distinguish the two email addresses rather than labelling both Email address (D10)", async () => {
    const { req, res, render } = context(completeJourney());

    await GET(req, res, vi.fn());

    const email = rows(render).find((row) => row.key.text.includes("mail"));
    expect(email?.key.text).toBe("Email address for correspondence");
    expect(email?.key.text).not.toBe("Email address");
  });

  it("should offer Submit only when every question has been answered", async () => {
    const { req, res, render } = context(completeJourney());

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ complete: true, nextPage: null, submitButton: "Submit" });
  });

  it("should point an incomplete journey at the question still owed, with no Submit button", async () => {
    const state = completeJourney();
    delete state.answers.submittersemailaddress_email_1;
    const { req, res, render } = context(state);

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ complete: false, nextPage: "/submittersemailaddress" });
  });

  it("should not send the application, and should say so, when the summary was rendered from an older draft", async () => {
    vi.mocked(isPostedRevisionStale).mockReturnValueOnce(true);
    const { req, res, render, redirect } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(payForJourney).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors[0]?.text).toContain("changed in another window");
  });

  it("should start the payment and send the browser to the card page, with a 303 so a reload cannot re-POST it", async () => {
    const { req, res, redirect } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(payForJourney).toHaveBeenCalledWith(req.session);
    expect(redirect).toHaveBeenCalledWith(303, NEXT_URL);
  });

  it("should not submit or rotate the session before payment: the return route does both", async () => {
    const { req, res, regenerate } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(regenerate).not.toHaveBeenCalled();
  });

  it("should give the holding page a fresh allowance of checks for each payment attempt", async () => {
    const { req, res, state } = context({ ...completeJourney(), paymentChecks: 7 });

    await POST(req, res, vi.fn());

    expect(state.paymentChecks).toBeUndefined();
  });

  it.each([
    { outcome: { status: "already-paid", applicationId: "app-1" } as const, destination: "/payment-return/app-1" },
    { outcome: { status: "submitted" } as const, destination: "/confirmation" },
    { outcome: { status: "not-found" } as const, destination: "/check-answers" },
    { outcome: { status: "unavailable" } as const, destination: "/payment-unavailable" }
  ])("should send $outcome.status to $destination", async ({ outcome, destination }) => {
    vi.mocked(payForJourney).mockResolvedValue(outcome);
    const { req, res, redirect, render } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, destination);
    expect(render).not.toHaveBeenCalled();
  });

  it("should refuse an incomplete application with an error summary linking to the question owed", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "blocked", blocker: { kind: "incomplete", page: "/ajconsent" } });
    const { req, res, redirect, render } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "You have not answered every question. Answer the remaining questions before sending this application.", href: "/ajconsent" }
    ]);
  });

  it("should refuse an application with no citizenship section, linking to the citizenship pages (I-1)", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "blocked", blocker: { kind: "no-citizenship-section", page: "/citizenshipsection" } });
    const { req, res, render } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(model(render).errors[0]).toMatchObject({ href: "/citizenshipsection" });
    expect(model(render).errors[0].text).toContain("British Nationality Act 1981");
  });

  it("should show why there is no Submit, and the contact route instead, when the evidence has not been stored", async () => {
    const { req, res, render } = context(withUnstoredEvidence());

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      complete: true,
      evidenceErrors: [{ text: UNSTORED_MESSAGE, href: "/ajuploadsupporting" }],
      cannotSendHeading: "You cannot send this application online yet",
      sendMessage: "Send us a message"
    });
  });

  it("should offer Submit, with no evidence error, once every held file has been stored", async () => {
    const { req, res, render } = context(completeJourney());

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ evidenceErrors: [] });
  });

  it("should refuse unstored evidence on POST without calling the api, rendering the error with no way to pay", async () => {
    const actual = await vi.importActual<typeof import("../../payment/pay-for-application.js")>("../../payment/pay-for-application.js");
    vi.mocked(payForJourney).mockImplementationOnce(actual.payForJourney);
    const { req, res, render, redirect } = context(withUnstoredEvidence());
    // Signed in, so it is the gate and not the missing sign-in that stops the calls below.
    Object.assign(req.session, { citizenSignIn: { citizen: { accessToken: "citizen-access-token" } } });

    await POST(req, res, vi.fn());

    expect(createDraft).not.toHaveBeenCalled();
    expect(getDraft).not.toHaveBeenCalled();
    expect(saveDraft).not.toHaveBeenCalled();
    expect(startPayment).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: UNSTORED_MESSAGE, href: "/ajuploadsupporting" }]);
    expect(model(render).evidenceErrors).toEqual([{ text: UNSTORED_MESSAGE, href: "/ajuploadsupporting" }]);
  });

  describe("with the files the api holds (plan 5b decision 3)", () => {
    const STORED = { id: "doc-9", field: "ajuploadsupporting_multiupload_1", name: "passport.pdf", mimeType: "application/pdf", sizeBytes: 2048 };

    it("should show a resumed draft's files from the api's list, and offer Submit", async () => {
      const { req, res, render } = resumedDraft();
      vi.mocked(listDocuments).mockResolvedValue({ ok: true, data: [STORED] });

      await GET(req, res, vi.fn());

      expect(listDocuments).toHaveBeenCalledWith("d-1", "citizen-access-token", expect.anything());
      expect(model(render)).toMatchObject({ complete: true, evidenceErrors: [] });
      expect(rows(render).find((row) => row.key.text === "Supporting documents")?.value).toEqual({ text: "passport.pdf" });
    });

    it("should start the payment for a resumed draft whose evidence the api holds", async () => {
      const { req, res, redirect } = resumedDraft();
      vi.mocked(listDocuments).mockResolvedValue({ ok: true, data: [STORED] });
      vi.mocked(payForJourney).mockImplementationOnce(async (session) => {
        expect(getJourney(session).uploads).toEqual({
          ajuploadsupporting_multiupload_1: [{ id: "doc-9", documentId: "doc-9", name: "passport.pdf", mimeType: "application/pdf", size: 2048 }]
        });
        return { status: "redirect", nextUrl: NEXT_URL };
      });

      await POST(req, res, vi.fn());

      expect(redirect).toHaveBeenCalledWith(303, NEXT_URL);
    });

    it("should replace a file the session remembered but the api no longer holds, leaving the page unanswered", async () => {
      const { req, res, render } = resumedDraft({ ajuploadsupporting_multiupload_1: [{ ...HELD_FILE, documentId: "doc-1" }] });
      vi.mocked(listDocuments).mockResolvedValue({ ok: true, data: [] });

      await GET(req, res, vi.fn());

      expect(getJourney(req.session).uploads).toEqual({});
      expect(model(render)).toMatchObject({ complete: false, nextPage: "/ajuploadsupporting" });
    });

    it.each([
      ["unavailable", { kind: "unavailable" }],
      ["a timeout", { kind: "timeout" }]
    ] as const)("should render the unavailable page, never an empty list, when the list read is %s", async (_name, error) => {
      const { req, res, render, status } = resumedDraft();
      vi.mocked(listDocuments).mockResolvedValue({ ok: false, error: { ...error, message: "x" } });

      await GET(req, res, vi.fn());

      expect(status).toHaveBeenCalledWith(503);
      expect(render).toHaveBeenCalledWith("draft-notice", expect.objectContaining({ title: "Sorry, there is a problem with the service" }));
      expect(getJourney(req.session).uploads).toBeUndefined();
    });

    it("should not start a payment when the list read fails on Submit", async () => {
      const { req, res, render } = resumedDraft();
      vi.mocked(listDocuments).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "x" } });

      await POST(req, res, vi.fn());

      expect(payForJourney).not.toHaveBeenCalled();
      expect(render).toHaveBeenCalledWith("draft-notice", expect.anything());
    });

    it("should still block a file the api did not store, when the draft has none at the api to list", async () => {
      // A journey with no draft yet has nothing at the api to read, so what it holds is all there is, and the gate decides.
      const actual = await vi.importActual<typeof import("../../payment/pay-for-application.js")>("../../payment/pay-for-application.js");
      vi.mocked(payForJourney).mockImplementationOnce(actual.payForJourney);
      const { req, res, render } = context(withUnstoredEvidence());
      Object.assign(req.session, { citizenSignIn: { citizen: { accessToken: "citizen-access-token" } } });

      await POST(req, res, vi.fn());

      expect(listDocuments).not.toHaveBeenCalled();
      expect(startPayment).not.toHaveBeenCalled();
      expect(model(render).errors).toEqual([{ text: UNSTORED_MESSAGE, href: "/ajuploadsupporting" }]);
    });

    /** A draft just opened after sign-in: the answers are at the api, and the session has no record of its files. */
    function resumedDraft(uploads?: JourneyState["uploads"]) {
      const { answers, citizenship } = completeJourney();
      const journey: JourneyState = { answers: {}, visited: [], applicationId: "d-1", ...(uploads ? { uploads } : {}) };
      const fixture = context(journey);
      const status = vi.fn(() => ({ render: fixture.render }));
      Object.assign(fixture.res, { status });
      Object.assign(fixture.req.session, { citizenSignIn: { citizen: { accessToken: "citizen-access-token" } } });
      vi.mocked(getDraft).mockResolvedValue({
        ok: true,
        data: {
          id: "d-1",
          answers,
          progress: [],
          citizenship: citizenship ?? null,
          revision: 1,
          createdAt: "2026-12-01T09:00:00Z",
          updatedAt: "2026-12-01T09:00:00Z",
          expiresAt: "2026-12-31T09:00:00Z"
        }
      });
      return { ...fixture, status };
    }
  });

  it("should end the session rather than show a failure when the API refuses the citizen's token", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "failed", error: { kind: "unauthorized", message: "expired" } });
    const { req, res, render } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(endAndLandOnTimedOut).toHaveBeenCalledWith(req, res, "token-refused");
    expect(render).not.toHaveBeenCalled();
  });

  it("should tell the applicant their answers are safe when the payment could not be started in time", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "failed", error: { kind: "timeout", message: "slow" } });
    const { req, res, render, redirect } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    // Focus returns to the button that was pressed: nothing on this page caused the failure, and that
    // is also where the retry is.
    expect(model(render).errors).toEqual([
      { text: "We could not send your application in time. Try again in a few minutes. Your answers have been saved.", href: "#submit" }
    ]);
  });

  it("should show the answers-problem copy, and not send the browser to GOV.UK Pay, when the api refuses to start the payment (400)", async () => {
    vi.mocked(payForJourney).mockResolvedValue({
      status: "failed",
      error: {
        kind: "validation",
        status: 400,
        message: "deed-poll-api answered 400",
        fieldErrors: [{ field: "legalrepresentative_email_1", message: "required" }]
      }
    });
    const { req, res, render, redirect } = context(legalRepJourney());

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "There is a problem with the answers given. Check your answers and try again.", href: "#submit" }]);
  });

  it("should never render what the API said, only its own copy", async () => {
    vi.mocked(payForJourney).mockResolvedValue({
      status: "failed",
      error: { kind: "validation", message: "answers.ajnewname_text_1: must not be blank", fieldErrors: [{ field: "x", message: "y" }] }
    });
    const { req, res, render } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(model(render).errors[0].text).toBe("There is a problem with the answers given. Check your answers and try again.");
  });

  it("should still show the answers when a submission is refused, so the page is not left empty", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "failed", error: { kind: "timeout", message: "no answer" } });
    const { req, res, render } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(rows(render)).toHaveLength(17);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context(completeJourney(), { locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Gwiriwch eich atebion");
    expect(rows(render)[0].actions.items[0].text).toBe("Newid");
    expect(rows(render).map((row) => row.key.text)).toContain("Cyfeiriad e-bost ar gyfer gohebiaeth");
    expect(view.submitButton).toBe("Cyflwyno");
  });

  it("should show nothing to confirm for a journey that has not started", async () => {
    const { req, res, render } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(rows(render)).toEqual([]);
    expect(model(render)).toMatchObject({ complete: false, nextPage: "/journeytype" });
  });
});

describe("check-answers payment-started events", () => {
  const PERSONAL = ["applicant@example.com", "01632 960001", "AA1 1AA", "Sample", "app-1", "card.payments.service.gov.uk", "secure/abc", "citizen-token"];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  it.each([
    ["handed-over", { status: "redirect", nextUrl: NEXT_URL } as const],
    ["already-paid", { status: "already-paid", applicationId: "app-1" } as const]
  ])("should log one %s payment start naming the route, and none of the answers, the draft or the card page", async (reason, outcome) => {
    vi.mocked(payForJourney).mockResolvedValue(outcome);
    const { req, res } = context(completeJourney());
    Object.assign(req, { route: { path: "/check-answers" } });

    await POST(req, res, vi.fn());

    expect(vi.mocked(console.info).mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
      { securityEvent: "payment-started", reason, route: "/check-answers" }
    ]);
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    for (const value of PERSONAL) expect(logged).not.toContain(value);
  });

  it("should log no payment start when the payment could not be started", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "unavailable" });
    const { req, res } = context(completeJourney());

    await POST(req, res, vi.fn());

    expect(console.info).not.toHaveBeenCalled();
  });
});

function context(state: JourneyState, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  // `regenerate` and `save` are the real session's, not extras for the test: submission rotates the
  // session id — see `security/regenerate-session.ts` — and a fixture without them would make the page
  // pass a test it cannot pass in a browser.
  const regenerate = vi.fn((callback: (error?: unknown) => void) => callback());
  const save = vi.fn((callback: (error?: unknown) => void) => callback());
  const req = { session: { deedPollJourney: state, regenerate, save }, body: {}, query: {} } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect, regenerate, state };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

function rows(render: ReturnType<typeof vi.fn>): SummaryRow[] {
  return model(render).groups.flatMap((group) => group.rows);
}

interface SummaryRow {
  key: { text: string };
  value: { text: string };
  actions: { items: { href: string; text: string; visuallyHiddenText: string }[] };
}

interface ViewModel {
  title: string;
  errors: { text: string; href: string }[];
  groups: { heading: string | null; rows: SummaryRow[] }[];
  complete: boolean;
  evidenceErrors: { text: string; href: string }[];
  nextPage: string | null;
  submitButton: string;
}

function withUnstoredEvidence(): JourneyState {
  return { ...completeJourney(), uploads: { ajuploadsupporting_multiupload_1: [HELD_FILE] } };
}

function legalRepJourney(): JourneyState {
  const state = completeJourney();
  return {
    ...state,
    answers: {
      ...state.answers,
      ajyourself_radios_1: "No, I am a legal representative changing a client's name",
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
    answers: {
      ...state.answers,
      ajyourself_radios_1: "No, I am completing this form on behalf of someone else, who is unable to complete the form"
    },
    uploads: {
      ...state.uploads,
      consentlettertolodgeonbehalfofanadult_multiupload_1: [{ ...HELD_FILE, id: "2", name: "consent.pdf", documentId: "doc-2" }]
    }
  };
}

/** The shortest complete adult own-name journey: an applicant holding a naturalisation certificate. */
function completeJourney(): JourneyState {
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
      applicantsaddress_address_1: { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" },
      ajcurrentstatus_radios_1: "Widowed",
      ajnationality_radios_1: "British citizen",
      naturalisation_radios_1: "Yes",
      ajconsent_checkboxes_1: ["By ticking this box, I declare that all the information provided is true and documents provided are genuine"],
      submittersemailaddress_email_1: "applicant@example.com",
      contacttelephonenumber_number_1: "01632 960001"
    },
    visited: [],
    // Stored, as only the future upload will make a file: the evidence gate has its own tests here.
    uploads: { ajuploadsupporting_multiupload_1: [{ ...HELD_FILE, documentId: "doc-1" }] },
    citizenship: { section: "Section 6 (1)", provenance: "derived" }
  };
}
