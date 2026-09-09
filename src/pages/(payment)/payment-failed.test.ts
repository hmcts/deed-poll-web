import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { paymentOutcome } from "../../payment/payment-status.js";
import { GET } from "./payment-failed.js";

vi.mock("../../payment/payment-status.js", () => ({ paymentOutcome: vi.fn() }));

describe("payment failed page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
  });

  it("should say no payment was received and offer another attempt on the same application", async () => {
    const { req, res, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      title: "Your payment was not completed",
      body: "We have not received a payment for this application.",
      // The retry starts at the fee page, so the amount is re-read from the API before it is offered.
      tryAgainHref: "/pay",
      tryAgain: "Try the payment again"
    });
  });

  it("should quote the reference so the applicant can identify the application they are paying for", async () => {
    const { req, res, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(model(render).referenceSentence).toBe("Your application reference is KBDP2026-000123.");
  });

  it("should send an applicant holding only a draft back to the summary, since every sentence here says the application was sent", async () => {
    const { req, res, redirect, render } = context({ answers: {}, visited: [], applicationId: "app-1" });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
    expect(render).not.toHaveBeenCalled();
  });

  it("should send an applicant with nothing submitted back to the summary", async () => {
    const { req, res, redirect, render } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
    expect(render).not.toHaveBeenCalled();
  });

  it("should not tell an applicant whose payment succeeded that it was not completed", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/confirmation");
    expect(render).not.toHaveBeenCalled();
  });

  it("should not assert a payment failed while nobody has an answer for it yet", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("checking");
    const { req, res, redirect, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-pending");
    expect(render).not.toHaveBeenCalled();
  });

  it("should ask the API again on every visit, so a bookmark cannot assert a stale outcome", async () => {
    const { req, res } = context(submitted());

    await GET(req, res, vi.fn());
    await GET(req, res, vi.fn());

    expect(paymentOutcome).toHaveBeenCalledTimes(2);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context(submitted(), { locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Ni chwblhawyd eich taliad");
    expect(model(render).referenceSentence).toBe("Cyfeirnod eich cais yw KBDP2026-000123.");
  });
});

function context(state: JourneyState, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { deedPollJourney: state }, query: {} } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface ViewModel {
  title: string;
  body: string;
  referenceSentence: string | null;
  tryAgain: string;
  tryAgainHref: string;
}

/** A journey whose application has been created and submitted at the API. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}
