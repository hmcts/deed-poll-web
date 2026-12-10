import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { payForJourney } from "../../payment/pay-for-application.js";
import { paymentOutcome } from "../../payment/payment-status.js";
import { GET, POST } from "./pay.js";

vi.mock("../../payment/pay-for-application.js", () => ({ payForJourney: vi.fn() }));
// `resetPaymentChecks` is deliberately the real one — the test that asserts a fresh allowance reads the
// state it writes.
vi.mock("../../payment/payment-status.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../payment/payment-status.js")>()),
  paymentOutcome: vi.fn()
}));

const NEXT_URL = "https://card.test/pay/RC-1";

describe("pay page", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(payForJourney).mockResolvedValue({ status: "redirect", nextUrl: NEXT_URL });
    // No payment has succeeded, which is the only state this page serves.
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
  });

  it("should send a citizen whose payment already succeeded to the return route, which submits", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(302, "/payment-return");
    expect(render).not.toHaveBeenCalled();
  });

  it("should refuse to start a second payment when one has already succeeded", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect } = context(submitted());

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/payment-return");
    expect(payForJourney).not.toHaveBeenCalled();
  });

  it("should send an applicant whose payment is still being checked to the holding page", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("checking");
    const { req, res, redirect, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(302, "/payment-pending");
    expect(render).not.toHaveBeenCalled();
  });

  it("should offer Continue to payment and no amount, because GOV.UK Pay shows the fee", async () => {
    const { req, res, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(model(render).errors).toEqual([]);
    expect(model(render)).not.toHaveProperty("feeSentence");
    expect(payForJourney).not.toHaveBeenCalled();
  });

  it("should send a session with no draft back to the summary", async () => {
    const { req, res, redirect, render } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
    expect(paymentOutcome).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
  });

  it("should offer only a retry, with no payment button, when the payment could not be started", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "failed", error: { kind: "unknown", message: "teapot" } });
    const { req, res, render } = context(submitted());

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([
      {
        text: "We could not start your payment. Try again in a few minutes. Your application has been sent and is waiting for payment.",
        href: "#try-again"
      }
    ]);
  });

  it("should redirect to the URL the API returned, with a 303 so a reload cannot start a second payment", async () => {
    const { req, res, redirect } = context(submitted());

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, NEXT_URL);
  });

  it("should start the payment for the session's draft", async () => {
    const { req, res } = context(submitted());

    await POST(req, res, vi.fn());

    expect(payForJourney).toHaveBeenCalledWith(req.session);
  });

  it("should give the holding page a fresh allowance of checks for each attempt", async () => {
    const state = { ...submitted(), paymentChecks: 9 };
    const { req, res } = context(state);

    await POST(req, res, vi.fn());

    expect(state.paymentChecks).toBeUndefined();
  });

  it("should send an already-paid draft to its return route, which submits it", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "already-paid", applicationId: "app-1" });
    const { req, res, redirect } = context(submitted());

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/payment-return/app-1");
  });

  it("should keep the applicant on the page with a retry when the payment could not be started", async () => {
    vi.mocked(payForJourney).mockResolvedValue({ status: "failed", error: { kind: "timeout", message: "no answer" } });
    const { req, res, render, redirect } = context(submitted());

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render)).toMatchObject({ tryAgainHref: "/pay" });
    expect(model(render).errors[0].text).toContain("did not respond in time");
  });

  it("should never render what the API said, only its own copy", async () => {
    vi.mocked(payForJourney).mockResolvedValue({
      status: "failed",
      error: { kind: "validation", message: "return_url: must be absolute", fieldErrors: [] }
    });
    const { req, res, render } = context(submitted());

    await POST(req, res, vi.fn());

    expect(model(render).errors[0].text).toBe("We could not take a payment for this application. Try again in a few minutes. Your application has been sent.");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context(submitted(), { locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Talu am eich cais");
  });
});

function context(state: JourneyState, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: { deedPollJourney: state, citizenSignIn: { citizen: { accessToken: "citizen-token" } } },
    body: {},
    query: {}
  } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface ViewModel {
  title: string;
  tryAgainHref: string;
  errors: { text: string; href: string }[];
}

/** A journey holding a draft whose payment has not succeeded. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1" };
}
