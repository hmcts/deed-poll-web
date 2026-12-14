import { type ApiError, paymentStatus, submitApplication } from "@hmcts/deed-poll-api-client";
import { emptyJourney, getJourney, type JourneyState } from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { submitPaidApplication } from "./submit-application.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({
  paymentStatus: vi.fn(),
  submitApplication: vi.fn()
}));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const REFERENCE = "KBDP2026-000123";
const TOKEN = "citizen-access-token";
const HELD_FILE = { id: "1", name: "certificate.pdf", mimeType: "application/pdf", size: 2048 };

describe("submitPaidApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(submitApplication).mockResolvedValue({ ok: true, data: { reference: REFERENCE } });
  });

  it("should submit the session's draft with the citizen's bearer and keep the reference", async () => {
    const session = sessionWith(paidDraft());

    const outcome = await submitPaidApplication(session, CONFIG);

    expect(outcome).toEqual({ status: "submitted", reference: REFERENCE });
    expect(submitApplication).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
    expect(getJourney(session).reference).toBe(REFERENCE);
  });

  it("should not call the api again for a session that already holds the reference", async () => {
    const outcome = await submitPaidApplication(sessionWith({ ...paidDraft(), reference: REFERENCE }), CONFIG);

    expect(outcome).toEqual({ status: "submitted", reference: REFERENCE });
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("should report no application for a session with no draft", async () => {
    const outcome = await submitPaidApplication(sessionWith({ ...emptyJourney(), answers: {}, visited: [] }), CONFIG);

    expect(outcome).toEqual({ status: "payment", outcome: "no-application" });
  });

  it("should refuse a journey holding evidence the api has not stored, without calling the api", async () => {
    const session = sessionWith({ ...paidDraft(), uploads: { ajuploadsupporting_multiupload_1: [{ ...HELD_FILE, documentId: "" }] } });

    const outcome = await submitPaidApplication(session, CONFIG);

    expect(outcome).toEqual({ status: "unstored-evidence" });
    expect(submitApplication).not.toHaveBeenCalled();
    expect(getJourney(session).reference).toBeUndefined();
  });

  it("should refuse a session with no record of its files, as one restored after signing in again is", async () => {
    const { uploads: _, ...restored } = paidDraft();

    const outcome = await submitPaidApplication(sessionWith(restored), CONFIG);

    expect(outcome).toEqual({ status: "unstored-evidence" });
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("should submit as before when every held file has been stored", async () => {
    const session = sessionWith({ ...paidDraft(), uploads: { ajuploadsupporting_multiupload_1: [{ ...HELD_FILE, documentId: "doc-1" }] } });

    const outcome = await submitPaidApplication(session, CONFIG);

    expect(outcome).toEqual({ status: "submitted", reference: REFERENCE });
    expect(submitApplication).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
  });

  it("should submit an on-behalf draft once its consent letter and supporting documents are both stored", async () => {
    const session = sessionWith({
      ...paidDraft(),
      uploads: {
        consentlettertolodgeonbehalfofanadult_multiupload_1: [{ ...HELD_FILE, id: "2", documentId: "doc-2" }],
        ajuploadsupporting_multiupload_1: [{ ...HELD_FILE, documentId: "doc-1" }]
      }
    });

    const outcome = await submitPaidApplication(session, CONFIG);

    expect(outcome).toEqual({ status: "submitted", reference: REFERENCE });
  });

  it("should refuse an on-behalf draft whose consent letter the api has not stored", async () => {
    const session = sessionWith({
      ...paidDraft(),
      uploads: {
        consentlettertolodgeonbehalfofanadult_multiupload_1: [{ ...HELD_FILE, id: "2", documentId: "" }],
        ajuploadsupporting_multiupload_1: [{ ...HELD_FILE, documentId: "doc-1" }]
      }
    });

    const outcome = await submitPaidApplication(session, CONFIG);

    expect(outcome).toEqual({ status: "unstored-evidence" });
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("should submit once for two concurrent return pages, and give both the same reference", async () => {
    // Two requests, each with its own deserialised copy of one stored journey, as express-session hands them.
    const stored = paidDraft();
    const first = sessionWith(structuredClone(stored));
    const second = sessionWith(structuredClone(stored));

    const [a, b] = await Promise.all([submitPaidApplication(first, CONFIG), submitPaidApplication(second, CONFIG)]);

    expect(a).toEqual({ status: "submitted", reference: REFERENCE });
    expect(b).toEqual({ status: "submitted", reference: REFERENCE });
    expect(submitApplication).toHaveBeenCalledTimes(1);
    expect(getJourney(second).reference).toBe(REFERENCE);
  });

  it("should read the payment again on a 402, and route by what it says", async () => {
    givenSubmitFails({ kind: "payment-required", status: 402, message: "unpaid" });
    vi.mocked(paymentStatus).mockResolvedValue({ ok: true, data: { state: "failed", nextUrl: null, amountPence: 4200 } });

    const outcome = await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(outcome).toEqual({ status: "payment", outcome: "not-paid" });
    expect(paymentStatus).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
  });

  it("should keep checking, rather than submit in a loop, when the re-read after a 402 says success", async () => {
    givenSubmitFails({ kind: "payment-required", status: 402, message: "unpaid" });
    vi.mocked(paymentStatus).mockResolvedValue({ ok: true, data: { state: "success", nextUrl: null, amountPence: 4200 } });

    const outcome = await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(outcome).toEqual({ status: "payment", outcome: "checking" });
    expect(submitApplication).toHaveBeenCalledTimes(1);
  });

  it("should submit once more after a STALE_REVISION, and succeed with that answer", async () => {
    vi.mocked(submitApplication)
      .mockResolvedValueOnce({ ok: false, error: { kind: "conflict", status: 409, code: "STALE_REVISION", message: "stale" } })
      .mockResolvedValueOnce({ ok: true, data: { reference: REFERENCE } });

    const outcome = await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(outcome).toEqual({ status: "submitted", reference: REFERENCE });
    expect(submitApplication).toHaveBeenCalledTimes(2);
  });

  it("should report a problem after a second STALE_REVISION, without a third try", async () => {
    givenSubmitFails({ kind: "conflict", status: 409, code: "STALE_REVISION", message: "stale" });

    const outcome = await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(outcome).toEqual({ status: "problem" });
    expect(submitApplication).toHaveBeenCalledTimes(2);
  });

  it.each<ApiError>([
    { kind: "conflict", status: 409, code: "PAYMENT_ALREADY_USED", message: "used" },
    { kind: "validation", status: 400, message: "bad" },
    { kind: "not-found", status: 404, message: "gone" }
  ])("should report a problem, without retrying, for $kind $code", async (error) => {
    givenSubmitFails(error);

    const outcome = await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(outcome).toEqual({ status: "problem" });
    expect(submitApplication).toHaveBeenCalledTimes(1);
  });

  it("should report unstored evidence, not a problem, when the api refuses the draft for a missing upload", async () => {
    givenSubmitFails({
      kind: "validation",
      status: 400,
      message: "bad",
      fieldErrors: [{ field: "ajuploadsupporting_multiupload_1", message: "Upload at least one file" }]
    });

    const outcome = await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(outcome).toEqual({ status: "unstored-evidence" });
  });

  it("should still report a problem for a validation refusal naming only other fields", async () => {
    givenSubmitFails({ kind: "validation", status: 400, message: "bad", fieldErrors: [{ field: "ajnewname_text_1", message: "Enter a name" }] });

    const outcome = await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(outcome).toEqual({ status: "problem" });
  });

  it("should report a 503 as unavailable", async () => {
    givenSubmitFails({ kind: "unavailable", status: 503, message: "down" });

    expect(await submitPaidApplication(sessionWith(paidDraft()), CONFIG)).toEqual({ status: "unavailable" });
  });

  it("should report a citizen bearer the api refuses as signed out", async () => {
    givenSubmitFails({ kind: "unauthorized", status: 401, message: "expired" });

    expect(await submitPaidApplication(sessionWith(paidDraft()), CONFIG)).toEqual({ status: "signed-out" });
  });

  it("should keep checking after a timeout, which may be a submit the api committed", async () => {
    givenSubmitFails({ kind: "timeout", message: "slow" });

    expect(await submitPaidApplication(sessionWith(paidDraft()), CONFIG)).toEqual({ status: "payment", outcome: "checking" });
  });

  it("should release the latch after a failure, so the next return page submits", async () => {
    const session = sessionWith(paidDraft());
    givenSubmitFails({ kind: "unavailable", status: 503, message: "down" });
    await submitPaidApplication(session, CONFIG);
    vi.mocked(submitApplication).mockResolvedValue({ ok: true, data: { reference: REFERENCE } });

    const outcome = await submitPaidApplication(session, CONFIG);

    expect(outcome).toEqual({ status: "submitted", reference: REFERENCE });
  });

  it("should not call the api without a signed-in citizen", async () => {
    const session = { deedPollJourney: paidDraft() } as unknown as Session;

    expect(await submitPaidApplication(session, CONFIG)).toEqual({ status: "signed-out" });
    expect(submitApplication).not.toHaveBeenCalled();
  });
});

describe("submitPaidApplication events", () => {
  const ROUTE = "/payment-return/:draftId";
  const PERSONAL = ["app-1", TOKEN, REFERENCE, "certificate.pdf"];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.mocked(submitApplication).mockResolvedValue({ ok: true, data: { reference: REFERENCE } });
    vi.mocked(paymentStatus).mockResolvedValue({ ok: true, data: { state: "failed", nextUrl: null, amountPence: 4200 } });
  });

  it("should log one submission naming the return route, and neither the draft, the token nor the reference", async () => {
    await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(securityEvents()).toEqual([{ securityEvent: "submitted", reason: "api-accepted", route: ROUTE }]);
    expectNothingPersonal();
  });

  it("should log nothing again for a session that already holds its reference", async () => {
    await submitPaidApplication(sessionWith({ ...paidDraft(), reference: REFERENCE }), CONFIG);

    expect(console.info).not.toHaveBeenCalled();
  });

  it("should log the unstored-evidence refusal without the file's name", async () => {
    const session = sessionWith({ ...paidDraft(), uploads: { ajuploadsupporting_multiupload_1: [{ ...HELD_FILE, documentId: "" }] } });

    await submitPaidApplication(session, CONFIG);

    expect(securityEvents()).toEqual([{ securityEvent: "submission-refused", reason: "unstored-evidence", route: ROUTE }]);
    expectNothingPersonal();
  });

  it("should log a refusal for a session with no signed-in citizen", async () => {
    await submitPaidApplication({ deedPollJourney: paidDraft() } as unknown as Session, CONFIG);

    expect(securityEvents()).toEqual([{ securityEvent: "submission-refused", reason: "signed-out", route: ROUTE }]);
  });

  it.each([
    ["payment-required", { kind: "payment-required", message: "unpaid" }],
    ["api-refused", { kind: "conflict", message: "PAYMENT_ALREADY_USED", code: "PAYMENT_ALREADY_USED" }],
    ["api-refused", { kind: "validation", message: "bad" }],
    ["api-unavailable", { kind: "unavailable", message: "down" }],
    ["signed-out", { kind: "unauthorized", message: "expired" }]
  ] as [string, ApiError][])("should log one %s refusal when the api answers %j", async (reason, error) => {
    givenSubmitFails(error);

    await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(securityEvents()).toEqual([{ securityEvent: "submission-refused", reason, route: ROUTE }]);
    expectNothingPersonal();
  });

  it("should log nothing when the api's answer leaves the outcome unknown", async () => {
    givenSubmitFails({ kind: "timeout", message: "slow" });

    await submitPaidApplication(sessionWith(paidDraft()), CONFIG);

    expect(console.info).not.toHaveBeenCalled();
  });

  function securityEvents(): unknown[] {
    return vi.mocked(console.info).mock.calls.map(([line]) => JSON.parse(String(line)));
  }

  function expectNothingPersonal(): void {
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    for (const value of PERSONAL) expect(logged).not.toContain(value);
  }
});

function givenSubmitFails(error: ApiError): void {
  vi.mocked(submitApplication).mockResolvedValue({ ok: false, error });
}

function sessionWith(state: JourneyState): Session {
  return { deedPollJourney: state, citizenSignIn: { citizen: { accessToken: TOKEN } } } as unknown as Session;
}

/**
 * Built on `emptyJourney` so the journey id the latch keys on comes from where production gets it. `uploads: {}` is
 * what `payForJourney` records for a route holding no files before it hands over to payment.
 */
function paidDraft(): JourneyState {
  return { ...emptyJourney(), answers: {}, visited: [], applicationId: "app-1", uploads: {} };
}
