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

  it("should say the payment is still being checked, nothing is sent yet, and not to pay again", async () => {
    const { req, res, render } = context(unpaid());

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({
      title: "We are still checking your payment",
      notSent: "Your application has not been sent yet.",
      doNotPayAgain: "Do not pay again. This usually takes a few minutes.",
      autoNote: "This page will check again automatically.",
      refreshSeconds: 5
    });
  });

  it("should check again at the draft's own return path, which is where the outcome is decided", async () => {
    const { req, res, render } = context(unpaid());

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ checkAgain: "Check again", checkAgainHref: "/payment-return/app-1" });
  });

  it("should stop refreshing once the allowance is used up, and keep the manual link", async () => {
    const { req, res, render } = context(unpaid());
    for (let check = 0; check < MAX_PAYMENT_CHECKS - 1; check++) await GET(req, res, vi.fn());

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ refreshSeconds: null, autoNote: null, checkAgainHref: "/payment-return/app-1" });
    // A payment that may yet succeed must not be presented as one to pay for again.
    expect(model(render).doNotPayAgain).toContain("Do not pay again");
  });

  it("should send a citizen with no draft back to the summary", async () => {
    const { req, res, redirect, render } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
    expect(render).not.toHaveBeenCalled();
  });

  it("should send a citizen whose application is already sent to its confirmation, asking the api nothing", async () => {
    const { req, res, redirect, render } = context({ ...unpaid(), reference: "KBDP2026-000123" });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/confirmation");
    expect(render).not.toHaveBeenCalled();
    expect(paymentOutcome).not.toHaveBeenCalled();
  });

  it("should hold rather than redirect when the payment succeeded but the submit could not settle", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect, render } = context(unpaid());

    await GET(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalled();
  });

  it("should hold and spend a check when the draft reads 404 because a submit may have committed", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("no-application");
    const state = unpaid();
    const { req, res, redirect, render } = context(state);

    await GET(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalled();
    expect(state.paymentChecks).toBe(1);
  });

  it("should leave for the retry page once the payment has resolved unpaid", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
    const { req, res, redirect, render } = context(unpaid());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-failed");
    expect(render).not.toHaveBeenCalled();
  });

  it("should spend none of the allowance on a visit whose outcome has already arrived", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
    const state = unpaid();
    const { req, res } = context(state);

    for (let visit = 0; visit < MAX_PAYMENT_CHECKS + 5; visit++) await GET(req, res, vi.fn());

    // Otherwise a stale tab refreshing against a resolved payment exhausts the wait a genuine next attempt needs.
    expect(state.paymentChecks).toBeUndefined();
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context(unpaid(), { locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ title: "Rydym yn dal i wirio eich taliad", checkAgain: "Gwirio eto" });
  });
});

function context(state: JourneyState, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { deedPollJourney: state, citizenSignIn: { citizen: { accessToken: "citizen-token" } } }, query: {} } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): Record<string, unknown> & { doNotPayAgain: string } {
  return render.mock.calls.at(-1)?.[1] as Record<string, unknown> & { doNotPayAgain: string };
}

/** A journey holding a draft whose payment has not resolved. Pay comes before submit, so it has no reference. */
function unpaid(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1" };
}
