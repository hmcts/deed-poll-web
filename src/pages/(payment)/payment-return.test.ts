import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { readPaymentBinding, restoreBoundApplication } from "../../payment/payment-binding.js";
import { paymentOutcome } from "../../payment/payment-status.js";
import { GET } from "./payment-return.js";

vi.mock("../../payment/payment-status.js", () => ({ paymentOutcome: vi.fn() }));
// `clearPaymentBinding` is deliberately the real one — the test that asserts the binding is spent reads
// the `clearCookie` call it makes, rather than trusting a stub of it.
vi.mock("../../payment/payment-binding.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../payment/payment-binding.js")>()),
  readPaymentBinding: vi.fn(),
  restoreBoundApplication: vi.fn()
}));

describe("payment return", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should send a paid application to the confirmation", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect } = context();

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/confirmation");
  });

  it("should send a payment that was not taken to the retry page", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
    const { req, res, redirect } = context();

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-failed");
  });

  it("should send an unresolved payment to the holding page rather than to either outcome", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("checking");
    const { req, res, redirect } = context();

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-pending");
  });

  it("should send an applicant with nothing submitted back to the summary", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("no-application");
    const { req, res, redirect } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
  });

  it("should render nothing, so nothing about the payment can be read from this URL", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(render).not.toHaveBeenCalled();
  });

  it("should ask the API on every visit, so a reload a day later gets the payment's current state", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("checking");
    const { req, res } = context();

    await GET(req, res, vi.fn());
    await GET(req, res, vi.fn());

    expect(paymentOutcome).toHaveBeenCalledTimes(2);
  });

  describe("when the session idled out while the applicant was paying", () => {
    it("should resume from the payment binding rather than treating them as having nothing submitted", async () => {
      // The case this exists for: 24-minute session, 90-minute GOV.UK Pay window. Without the binding an
      // anonymous applicant returns to an empty journey and is invited to start — and pay — again.
      vi.mocked(readPaymentBinding).mockReturnValue("app-1");
      vi.mocked(restoreBoundApplication).mockImplementation(async (state) => {
        state.applicationId = "app-1";
        state.reference = "KBDP2026-000123";
        return true;
      });
      vi.mocked(paymentOutcome).mockResolvedValue("paid");
      const { req, res, redirect } = context({ answers: {}, visited: [] });

      await GET(req, res, vi.fn());

      expect(restoreBoundApplication).toHaveBeenCalledWith(expect.objectContaining({ answers: {} }), "app-1");
      expect(redirect).toHaveBeenCalledWith("/confirmation");
    });

    it("should send them to the summary when the binding cannot be restored", async () => {
      vi.mocked(readPaymentBinding).mockReturnValue("app-1");
      vi.mocked(restoreBoundApplication).mockResolvedValue(false);
      vi.mocked(paymentOutcome).mockResolvedValue("no-application");
      const { req, res, redirect } = context({ answers: {}, visited: [] });

      await GET(req, res, vi.fn());

      expect(redirect).toHaveBeenCalledWith("/check-answers");
    });

    it("should not look for a binding when the session still has the application", async () => {
      // The session is the binding while it lasts; reading the cookie as well would be a second source of
      // truth for the same fact.
      vi.mocked(paymentOutcome).mockResolvedValue("checking");
      const { req, res } = context();

      await GET(req, res, vi.fn());

      expect(readPaymentBinding).not.toHaveBeenCalled();
      expect(restoreBoundApplication).not.toHaveBeenCalled();
    });
  });

  describe("spending the binding", () => {
    it("should clear it once the API says the payment succeeded", async () => {
      vi.mocked(paymentOutcome).mockResolvedValue("paid");
      const { req, res, clearCookie } = context();

      await GET(req, res, vi.fn());

      expect(clearCookie).toHaveBeenCalled();
    });

    it("should keep it when the payment was not taken, because a retry is allowed", async () => {
      vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
      const { req, res, clearCookie } = context();

      await GET(req, res, vi.fn());

      expect(clearCookie).not.toHaveBeenCalled();
    });

    it("should keep it while the outcome is still unresolved", async () => {
      vi.mocked(paymentOutcome).mockResolvedValue("checking");
      const { req, res, clearCookie } = context();

      await GET(req, res, vi.fn());

      expect(clearCookie).not.toHaveBeenCalled();
    });
  });
});

function context(state: JourneyState = submitted()) {
  const render = vi.fn();
  const redirect = vi.fn();
  const clearCookie = vi.fn();
  const req = { session: { deedPollJourney: state }, query: {}, cookies: {} } as unknown as Request;
  const res = { render, redirect, clearCookie, locals: {} } as unknown as Response;
  return { req, res, render, redirect, clearCookie, state };
}

/** A journey whose application has been created and submitted at the API. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}
