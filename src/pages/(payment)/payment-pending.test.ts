import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { MAX_PAYMENT_CHECKS, paymentOutcome } from "../../payment/payment-status.js";
import { GET } from "./payment-pending.js";

// `recordPaymentCheck` and the allowance are kept real: the counting is what these tests assert.
vi.mock("../../payment/payment-status.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../payment/payment-status.js")>()),
  paymentOutcome: vi.fn()
}));

describe("payment pending page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(paymentOutcome).mockResolvedValue("checking");
  });

  it("should tell the applicant the payment is being checked, and refresh to check it again", async () => {
    const { req, res, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      title: "We are checking your payment",
      body: "This can take a few moments. Do not close this page.",
      refreshSeconds: 5,
      // The re-check goes to the dispatcher, which is the one place the outcome is decided.
      checkAgainHref: "/payment-return"
    });
  });

  it("should offer a manual re-check as well, so the page works with the refresh ignored", async () => {
    const { req, res, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(model(render).checkAgain).toBe("Check your payment again");
  });

  it("should stop refreshing once the allowance is used up, rather than polling for the life of the session", async () => {
    const state = submitted();
    const { req, res, render } = context(state);
    for (let check = 0; check < MAX_PAYMENT_CHECKS - 1; check++) await GET(req, res, vi.fn());

    await GET(req, res, vi.fn());

    expect(model(render).refreshSeconds).toBeNull();
    expect(model(render).autoNote).toBeNull();
    expect(model(render).body).toContain("still checking");
    // A payment that may yet succeed must not be presented as one to pay for again.
    expect(model(render).body).toContain("do not need to pay again");
    expect(model(render).checkAgainHref).toBe("/payment-return");
  });

  it("should send an applicant with nothing submitted back to the summary", async () => {
    const { req, res, redirect, render } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
    expect(render).not.toHaveBeenCalled();
  });

  it("should leave for the confirmation once the payment has resolved, rather than still saying it is being checked", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/confirmation");
    expect(render).not.toHaveBeenCalled();
  });

  it("should leave for the retry page once the payment has resolved unpaid", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
    const { req, res, redirect, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-failed");
    expect(render).not.toHaveBeenCalled();
  });

  it("should spend none of the allowance on a visit whose outcome has already arrived", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const state = submitted();
    const { req, res } = context(state);

    for (let visit = 0; visit < MAX_PAYMENT_CHECKS + 5; visit++) await GET(req, res, vi.fn());

    // Otherwise a stale tab refreshing against a resolved payment exhausts the wait a genuine next
    // attempt needs.
    expect(state.paymentChecks).toBeUndefined();
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context(submitted(), { locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Rydym yn gwirio eich taliad");
    expect(model(render).checkAgain).toBe("Gwiriwch eich taliad eto");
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
  autoNote: string | null;
  refreshSeconds: number | null;
  checkAgain: string;
  checkAgainHref: string;
}

/** A journey whose application has been created and submitted at the API. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}
