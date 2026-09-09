import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { paymentOutcome } from "../../payment/payment-status.js";
import { GET } from "./payment-return.js";

vi.mock("../../payment/payment-status.js", () => ({ paymentOutcome: vi.fn() }));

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
});

function context(state: JourneyState = submitted()) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { deedPollJourney: state }, query: {} } as unknown as Request;
  const res = { render, redirect, locals: {} } as unknown as Response;
  return { req, res, render, redirect };
}

/** A journey whose application has been created and submitted at the API. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}
