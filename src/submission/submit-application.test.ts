import { createDraft, getApplication, getDraft, saveDraft, submitApplication } from "@hmcts/deed-poll-api-client";
import { applyAnswers, emptyJourney, getJourney, type JourneyState } from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitJourney } from "./submit-application.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({
  createDraft: vi.fn(),
  getApplication: vi.fn(),
  getDraft: vi.fn(),
  saveDraft: vi.fn(),
  submitApplication: vi.fn()
}));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const REFERENCE = "KBDP2026-000123";
const ACCESS_TOKEN = "citizen-access-token";

describe("submitJourney", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(createDraft).mockResolvedValue({ ok: true, data: application() });
    vi.mocked(submitApplication).mockResolvedValue({
      ok: true,
      data: { id: "app-1", reference: REFERENCE, status: "submitted", submittedAt: "2026-09-04T09:00:00Z" }
    });
  });

  it("should create the draft, submit it, and keep the reference on the journey", async () => {
    const session = sessionWith(completeJourney());

    const outcome = await submitJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "submitted", reference: REFERENCE });
    expect(getJourney(session).reference).toBe(REFERENCE);
    expect(getJourney(session).applicationId).toBe("app-1");
  });

  it("should display a reference in the format the API allocates", async () => {
    const outcome = await submitJourney(sessionWith(completeJourney()), CONFIG);

    if (outcome.status !== "submitted") throw new Error(`expected the application to be submitted, got ${outcome.status}`);
    expect(outcome.reference).toMatch(/^KBDP\d{4}-\d+$/);
  });

  it("should send the answers and the derived citizenship record, and nothing else", async () => {
    const state = completeJourney();

    await submitJourney(sessionWith(state), CONFIG);

    expect(createDraft).toHaveBeenCalledWith({ answers: state.answers, citizenship: state.citizenship }, ACCESS_TOKEN, CONFIG);
  });

  it("should clear answers from an abandoned branch out of the saved draft before submitting", async () => {
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: { ...application(), revision: 4 } as never });
    vi.mocked(saveDraft).mockResolvedValue({ ok: true, data: application() as never });
    const state = completeJourney();
    state.answers.ajoldname_text_2 = "Abandoned";
    state.answers.legalrepresentative_email_1 = "abandoned@example.com";
    const session = sessionWith({ ...state, applicationId: "app-1" });

    const outcome = await submitJourney(session, CONFIG);

    expect(outcome.status).toBe("submitted");
    const saved = vi.mocked(saveDraft).mock.calls[0][1];
    expect(saved.revision).toBe(4);
    expect(saved.answers).toEqual({ legalrepresentative_email_1: null });
    expect(vi.mocked(saveDraft).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(submitApplication).mock.invocationCallOrder[0]);
  });

  it("should not create a second application when Submit is pressed again after success", async () => {
    const session = sessionWith(completeJourney());
    await submitJourney(session, CONFIG);

    const outcome = await submitJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "already-submitted", reference: REFERENCE });
    expect(createDraft).toHaveBeenCalledTimes(1);
  });

  it("should create one application for a double-click, and report the same reference to both requests", async () => {
    // Two CONCURRENT requests, each with its own deserialised copy of ONE stored journey — which is what
    // express-session hands two requests that arrive together, and why a session flag cannot guard this.
    // Cloned rather than built twice, so the id is the one the store already held: the latch keys on it,
    // and a journey that only mints an id at submission gives the two copies different keys and no guard.
    const stored = completeJourney();
    const first = sessionWith(structuredClone(stored));
    const second = sessionWith(structuredClone(stored));

    const [a, b] = await Promise.all([submitJourney(first, CONFIG), submitJourney(second, CONFIG)]);

    expect(createDraft).toHaveBeenCalledTimes(1);
    expect([a.status, b.status].sort()).toEqual(["already-submitted", "submitted"]);
    expect(a).toMatchObject({ reference: REFERENCE });
    expect(b).toMatchObject({ reference: REFERENCE });
    // Both copies of the session hold the submission, so whichever response saves last cannot overwrite
    // it with a session that has no reference.
    expect(getJourney(second).reference).toBe(REFERENCE);
    expect(getJourney(second).applicationId).toBe("app-1");
  });

  it("should refuse to submit a journey that still has questions to answer", async () => {
    const state = completeJourney();
    delete state.answers.contacttelephonenumber_number_1;

    const outcome = await submitJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "blocked", blocker: { kind: "incomplete", page: "/contacttelephonenumber" } });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it("should refuse to submit an application with no citizenship section recorded (I-1)", async () => {
    const state = completeJourney();
    delete state.citizenship;

    const outcome = await submitJourney(sessionWith(state), CONFIG);

    expect(outcome).toEqual({ status: "blocked", blocker: { kind: "no-citizenship-section", page: "/citizenshipsection" } });
    expect(createDraft).not.toHaveBeenCalled();
  });

  it("should submit an undetermined section, which is recorded rather than missing (NAT-6)", async () => {
    const state = completeJourney();
    state.citizenship = { section: null, provenance: "awaiting-caseworker" };

    const outcome = await submitJourney(sessionWith(state), CONFIG);

    expect(outcome.status).toBe("submitted");
  });

  it("should report an unreachable API as a failure, with nothing stored", async () => {
    vi.mocked(createDraft).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });
    const session = sessionWith(completeJourney());

    const outcome = await submitJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "failed", error: { kind: "unavailable", message: "down" } });
    expect(getJourney(session).reference).toBeUndefined();
    expect(getJourney(session).applicationId).toBeUndefined();
  });

  it("should keep the draft's id when submitting it fails, so a retry submits that draft", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "no answer" } });
    const session = sessionWith(completeJourney());

    const outcome = await submitJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "failed", error: { kind: "timeout", message: "no answer" } });
    expect(getJourney(session).applicationId).toBe("app-1");
    expect(getJourney(session).reference).toBeUndefined();
  });

  it("should let the applicant try again after a failure rather than locking the latch shut", async () => {
    vi.mocked(submitApplication).mockResolvedValueOnce({ ok: false, error: { kind: "unavailable", message: "down" } });
    const session = sessionWith(completeJourney());
    await submitJourney(session, CONFIG);

    const outcome = await submitJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "submitted", reference: REFERENCE });
  });

  it("should submit the draft the API already holds on a retry, not create a second one", async () => {
    vi.mocked(submitApplication).mockResolvedValueOnce({ ok: false, error: { kind: "unavailable", message: "down" } });
    const session = sessionWith(completeJourney());
    await submitJourney(session, CONFIG);

    await submitJourney(session, CONFIG);

    // One draft, submitted twice. Creating a second would leave the first an orphan in the API's store
    // that nothing will ever submit or reap.
    expect(createDraft).toHaveBeenCalledTimes(1);
    expect(submitApplication).toHaveBeenNthCalledWith(2, "app-1", CONFIG);
  });

  it("should read the reference back when a retry is refused because the first submit had already committed", async () => {
    // A submit whose RESPONSE was lost — a timeout after the API wrote. The retry is answered 409, and
    // the application does have a reference; reporting a failure would strand the applicant on the
    // summary with an application filed and no way to pay for it, since the payment leg gates on the
    // reference.
    vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "conflict", message: "already submitted" } });
    vi.mocked(getApplication).mockResolvedValue({ ok: true, data: { ...application(), status: "submitted", reference: REFERENCE } });
    const session = sessionWith({ ...completeJourney(), applicationId: "app-1" });

    const outcome = await submitJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "already-submitted", reference: REFERENCE });
    expect(getJourney(session).reference).toBe(REFERENCE);
    // Never a second submit: a reference is quoted in correspondence, so it cannot be reissued.
    expect(submitApplication).toHaveBeenCalledTimes(1);
  });

  it("should report the conflict when the API has no reference to give, rather than inventing one", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "conflict", message: "already submitted" } });
    vi.mocked(getApplication).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });
    const session = sessionWith({ ...completeJourney(), applicationId: "app-1" });

    const outcome = await submitJourney(session, CONFIG);

    expect(outcome).toEqual({ status: "failed", error: { kind: "conflict", message: "already submitted" } });
    expect(getJourney(session).reference).toBeUndefined();
  });

  it("should keep submitting the saved draft when an answer changed after the failed attempt", async () => {
    vi.mocked(submitApplication).mockResolvedValueOnce({ ok: false, error: { kind: "unavailable", message: "down" } });
    const session = sessionWith(completeJourney());
    await submitJourney(session, CONFIG);

    // The page save that follows a change link updates the same draft, so its id is the one to submit.
    applyAnswers(getJourney(session), { ajnewname_text_1: "Alexander" }, ["ajnewname_text_1"]);
    await submitJourney(session, CONFIG);

    expect(createDraft).toHaveBeenCalledTimes(1);
    expect(submitApplication).toHaveBeenCalledTimes(2);
  });
});

function application() {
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

/** A session holding a journey, as `getJourney` stores it. */
function sessionWith(state: JourneyState): Session {
  return { deedPollJourney: state, citizenSignIn: { citizen: { accessToken: ACCESS_TOKEN } } } as unknown as Session;
}

/**
 * The shortest complete adult own-name journey: an applicant holding a naturalisation certificate.
 *
 * Built on `emptyJourney` so the id comes from where production gets it. Hard-coding one let the
 * double-click test pass against a state no applicant is ever in — the journey id was minted at
 * submission, so two concurrent requests really did latch on different keys.
 */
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
      ajconsent_checkboxes_1: ["By ticking this box, I declare that all the information provided is true and documents provided are genuine"],
      submittersemailaddress_email_1: "applicant@example.com",
      contacttelephonenumber_number_1: "01632 960001"
    },
    visited: [],
    uploads: { ajuploadsupporting_multiupload_1: [{ id: "1", name: "certificate.pdf", mimeType: "application/pdf", size: 2048 }] },
    citizenship: { section: "Section 6 (1)", provenance: "derived" }
  };
}
