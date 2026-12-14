import { type ApiError, type PaymentState, paymentStatus, submitApplication } from "@hmcts/deed-poll-api-client";
import { emptyJourney, getJourney, type JourneyState } from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { openDraftUploads } from "../journey/draft-session.js";
import { type ReturnOutcome, settlePaymentReturn } from "./payment-return.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({
  paymentStatus: vi.fn(),
  submitApplication: vi.fn()
}));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const TOKEN = "citizen-token";
const REFERENCE = "KBDP2026-000123";

describe("settlePaymentReturn", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(submitApplication).mockResolvedValue({ ok: true, data: { reference: REFERENCE } });
  });

  describe("with the draft on the session", () => {
    it("should submit a paid draft and keep its reference", async () => {
      givenPayment("success");
      const session = sessionWith(draft("app-1"));

      const outcome = await settlePaymentReturn(session, "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "submitted" });
      expect(submitApplication).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
      expect(getJourney(session).reference).toBe(REFERENCE);
    });

    it.each<[PaymentState, string]>([
      ["failed", "/payment-failed"],
      ["cancelled", "/payment-failed"],
      ["error", "/payment-failed"],
      ["created", "/payment-pending"],
      ["started", "/payment-pending"],
      ["submitted", "/payment-pending"],
      ["capturable", "/payment-pending"],
      ["unknown", "/payment-pending"],
      ["not_started", "/check-answers"]
    ])("should send a %s payment to %s without submitting", async (state, path) => {
      givenPayment(state);

      const outcome = await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path });
      expect(submitApplication).not.toHaveBeenCalled();
    });

    it("should treat a payment read the api could not answer as still being checked", async () => {
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "unavailable", status: 503, message: "down" } });

      const outcome = await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/payment-pending" });
    });

    it("should send a path id that differs from the session's to the session's own return path, reading nothing", async () => {
      const outcome = await settlePaymentReturn(sessionWith(draft("app-1")), "someone-elses", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/payment-return/app-1" });
      expect(paymentStatus).not.toHaveBeenCalled();
    });

    it("should send a session already submitted to its confirmation, so a refresh never submits again", async () => {
      const outcome = await settlePaymentReturn(sessionWith({ ...draft("app-1"), reference: REFERENCE }), "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/confirmation" });
      expect(paymentStatus).not.toHaveBeenCalled();
      expect(submitApplication).not.toHaveBeenCalled();
    });

    it("should read a lost reference back through the submit replay when the payment routes answer 404", async () => {
      // Submitted, but the response was lost: the payment routes now answer 404 and the replay answers 200.
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "gone" } });
      const session = sessionWith(draft("app-1"));

      const outcome = await settlePaymentReturn(session, "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "submitted" });
      expect(getJourney(session).reference).toBe(REFERENCE);
    });

    it("should send the citizen to check their answers when the replay finds no draft either", async () => {
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "gone" } });
      givenSubmitFails({ kind: "not-found", status: 404, message: "gone" });

      const outcome = await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/check-answers" });
    });
  });

  describe("submitting", () => {
    beforeEach(() => {
      givenPayment("success");
    });

    it("should read the payment again after a 402 and route by it", async () => {
      givenSubmitFails({ kind: "payment-required", status: 402, message: "unpaid" });
      vi.mocked(paymentStatus)
        .mockResolvedValueOnce({ ok: true, data: { state: "success", nextUrl: null, amountPence: 4200 } })
        .mockResolvedValueOnce({ ok: true, data: { state: "cancelled", nextUrl: null, amountPence: 4200 } });

      const outcome = await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/payment-failed" });
      expect(paymentStatus).toHaveBeenCalledTimes(2);
    });

    it("should submit once more after one STALE_REVISION", async () => {
      vi.mocked(submitApplication)
        .mockResolvedValueOnce({ ok: false, error: { kind: "conflict", status: 409, code: "STALE_REVISION", message: "stale" } })
        .mockResolvedValueOnce({ ok: true, data: { reference: REFERENCE } });

      expect(await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG)).toEqual({ kind: "submitted" });
    });

    it("should send a second STALE_REVISION to the problem page", async () => {
      givenSubmitFails({ kind: "conflict", status: 409, code: "STALE_REVISION", message: "stale" });

      expect(await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG)).toEqual({ kind: "redirect", path: "/payment-problem" });
    });

    it.each<ApiError>([
      { kind: "conflict", status: 409, code: "PAYMENT_ALREADY_USED", message: "used" },
      { kind: "validation", status: 400, message: "bad" },
      { kind: "not-found", status: 404, message: "gone" }
    ])("should send $kind $code on a paid draft to the problem page", async (error) => {
      givenSubmitFails(error);

      expect(await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG)).toEqual({ kind: "redirect", path: "/payment-problem" });
    });

    it("should not submit a paid draft whose journey holds evidence the api has not stored, and say it was not sent", async () => {
      givenPayment("success");
      const state = {
        ...draft("app-1"),
        uploads: { ajuploadsupporting_multiupload_1: [{ id: "1", name: "certificate.pdf", mimeType: "application/pdf", size: 2048 }] }
      };

      const outcome = await settlePaymentReturn(sessionWith(state), "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/application-not-sent" });
      expect(submitApplication).not.toHaveBeenCalled();
    });

    it("should send a 503 to the payments-unavailable page", async () => {
      givenSubmitFails({ kind: "unavailable", status: 503, message: "down" });

      expect(await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG)).toEqual({ kind: "redirect", path: "/payment-unavailable" });
    });

    it("should report the citizen signed out when the api refuses their bearer", async () => {
      givenSubmitFails({ kind: "unauthorized", status: 401, message: "expired" });

      expect(await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG)).toEqual({ kind: "signed-out" });
    });
  });

  describe("with no draft on the session, after signing in again", () => {
    it("should restore the path's draft id, and only the id, on the api's 200", async () => {
      givenPayment("started");
      const session = sessionWith(noDraft());

      const outcome = await settlePaymentReturn(session, "app-9", CONFIG);

      expect(paymentStatus).toHaveBeenCalledWith("app-9", TOKEN, CONFIG);
      expect(getJourney(session).applicationId).toBe("app-9");
      expect(getJourney(session).answers).toEqual({});
      expect(outcome).toEqual({ kind: "redirect", path: "/payment-pending" });
    });

    it("should not revive a hand-over marker left on a session that had lost its draft id", async () => {
      givenPayment("started");
      const session = sessionWith({ ...noDraft(), paymentHandedOver: { applicationId: "app-9", at: 1 } });

      await settlePaymentReturn(session, "app-9", CONFIG);

      expect(getJourney(session).applicationId).toBe("app-9");
      expect(getJourney(session).paymentHandedOver).toBeUndefined();
    });

    it("should not revive a hand-over marker when the submit replay restores the draft", async () => {
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "no" } });
      const session = sessionWith({ ...noDraft(), paymentHandedOver: { applicationId: "app-9", at: 1 } });

      await settlePaymentReturn(session, "app-9", CONFIG);

      expect(getJourney(session).reference).toBe(REFERENCE);
      expect(getJourney(session).paymentHandedOver).toBeUndefined();
    });

    it("should submit a restored draft whose payment succeeded once the api's list shows its evidence was stored", async () => {
      givenPayment("success");
      // What the real read does with the api's list: every file carries the api's id.
      vi.mocked(openDraftUploads).mockImplementationOnce(async ({ session }) => {
        getJourney(session).uploads = {
          ajuploadsupporting_multiupload_1: [{ id: "doc-1", documentId: "doc-1", name: "certificate.pdf", mimeType: "application/pdf", size: 2048 }]
        };
        return { ok: true };
      });
      const session = sessionWith(noDraft());

      const outcome = await settlePaymentReturn(session, "app-9", CONFIG);

      expect(openDraftUploads).toHaveBeenCalledWith({ session }, CONFIG);
      expect(outcome).toEqual({ kind: "submitted" });
      expect(submitApplication).toHaveBeenCalledWith("app-9", TOKEN, CONFIG);
    });

    it("should not submit a restored paid draft, and send it to the payments-unavailable page, when its files cannot be listed", async () => {
      givenPayment("success");
      vi.mocked(openDraftUploads).mockResolvedValueOnce({ ok: false, failure: "unavailable" });
      const session = sessionWith(noDraft());

      const outcome = await settlePaymentReturn(session, "app-9", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/payment-unavailable" });
      expect(submitApplication).not.toHaveBeenCalled();
      expect(getJourney(session).uploads).toBeUndefined();
    });

    it("should read the list again for a session that already records its files, so a stale copy cannot submit", async () => {
      givenPayment("success");
      const session = sessionWith(draft("app-1"));

      await settlePaymentReturn(session, "app-1", CONFIG);

      expect(openDraftUploads).toHaveBeenCalledWith({ session }, CONFIG);
    });

    it("should not submit when the api's list of a session's recorded files cannot be read", async () => {
      givenPayment("success");
      vi.mocked(openDraftUploads).mockResolvedValueOnce({ ok: false, failure: "unavailable" });

      const outcome = await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/payment-unavailable" });
      expect(submitApplication).not.toHaveBeenCalled();
    });

    it("should say the application was not sent when the api refuses it for missing evidence", async () => {
      givenSubmitFails({
        kind: "validation",
        status: 400,
        message: "bad",
        fieldErrors: [{ field: "consentlettertolodgeonbehalfofanadult_multiupload_1", message: "Upload at least one file" }]
      });

      const outcome = await settlePaymentReturn(sessionWith(draft("app-1")), "app-1", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/application-not-sent" });
    });

    it("should report the citizen signed out when the api refuses their bearer on the list", async () => {
      givenPayment("success");
      vi.mocked(openDraftUploads).mockResolvedValueOnce({ ok: false, failure: "session-over" });

      expect(await settlePaymentReturn(sessionWith(noDraft()), "app-9", CONFIG)).toEqual({ kind: "signed-out" });
      expect(submitApplication).not.toHaveBeenCalled();
    });

    it("should send a 404 to the start page with nothing set, when the replay is refused too, because the draft is not this citizen's", async () => {
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "no" } });
      vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "no" } });
      const session = sessionWith(noDraft());

      const outcome = await settlePaymentReturn(session, "someone-elses", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/" });
      expect(getJourney(session).applicationId).toBeUndefined();
      expect(getJourney(session).reference).toBeUndefined();
    });

    it("should recover the reference of this citizen's already-submitted draft through the submit replay", async () => {
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "no" } });
      const session = sessionWith(noDraft());

      const outcome = await settlePaymentReturn(session, "app-9", CONFIG);

      expect(submitApplication).toHaveBeenCalledWith("app-9", TOKEN, CONFIG);
      expect(outcome).toEqual({ kind: "submitted" });
      expect(getJourney(session).applicationId).toBe("app-9");
      expect(getJourney(session).reference).toBe(REFERENCE);
    });

    it.each<[ApiError, ReturnOutcome]>([
      [
        { kind: "payment-required", status: 402, message: "unpaid" },
        { kind: "redirect", path: "/" }
      ],
      [
        { kind: "conflict", status: 409, code: "PAYMENT_ALREADY_USED", message: "used" },
        { kind: "redirect", path: "/" }
      ],
      [
        { kind: "unavailable", status: 503, message: "down" },
        { kind: "redirect", path: "/payment-unavailable" }
      ],
      [
        { kind: "timeout", message: "slow" },
        { kind: "redirect", path: "/payment-unavailable" }
      ],
      [
        { kind: "invalid-response", message: "garbled" },
        { kind: "redirect", path: "/payment-unavailable" }
      ],
      [{ kind: "unauthorized", status: 401, message: "expired" }, { kind: "signed-out" }]
    ] as [ApiError, ReturnOutcome][])("should set nothing when the replay after a 404 answers %o, and route by why", async (error, expected) => {
      // Only a refusal says the draft is not this citizen's. An api that could not answer, or a sign-in it would not
      // accept, may still be hiding this citizen's reference, so it must not send them to the start.
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "not-found", status: 404, message: "no" } });
      vi.mocked(submitApplication).mockResolvedValue({ ok: false, error });
      const session = sessionWith(noDraft());

      expect(await settlePaymentReturn(session, "app-9", CONFIG)).toEqual(expected);
      expect(getJourney(session).applicationId).toBeUndefined();
      expect(getJourney(session).reference).toBeUndefined();
    });

    it("should set nothing when the api cannot answer, and say payments are unavailable", async () => {
      vi.mocked(paymentStatus).mockResolvedValue({ ok: false, error: { kind: "unavailable", status: 503, message: "down" } });
      const session = sessionWith(noDraft());

      const outcome = await settlePaymentReturn(session, "app-9", CONFIG);

      expect(outcome).toEqual({ kind: "redirect", path: "/payment-unavailable" });
      expect(getJourney(session).applicationId).toBeUndefined();
    });
  });

  it("should report a session with no signed-in citizen as signed out, reading nothing", async () => {
    const session = { deedPollJourney: draft("app-1") } as unknown as Session;

    expect(await settlePaymentReturn(session, "app-1", CONFIG)).toEqual({ kind: "signed-out" });
    expect(paymentStatus).not.toHaveBeenCalled();
  });
});

function givenPayment(state: PaymentState): void {
  vi.mocked(paymentStatus).mockResolvedValue({ ok: true, data: { state, nextUrl: null, amountPence: 4200 } });
}

function givenSubmitFails(error: ApiError): void {
  vi.mocked(submitApplication).mockResolvedValue({ ok: false, error });
}

function sessionWith(state: JourneyState): Session {
  return { deedPollJourney: state, citizenSignIn: { citizen: { accessToken: TOKEN } } } as unknown as Session;
}

/** `uploads: {}` is what `payForJourney` records before it hands over to payment. */
function draft(applicationId: string): JourneyState {
  return { ...emptyJourney(), answers: {}, visited: [], applicationId, uploads: {} };
}

function noDraft(): JourneyState {
  return { ...emptyJourney(), answers: {}, visited: [] };
}
