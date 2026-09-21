import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { feeToPay, startPayment } from "../../payment/pay-for-application.js";
import { paymentOutcome } from "../../payment/payment-status.js";
import { GET, POST } from "./pay.js";

vi.mock("../../payment/pay-for-application.js", () => ({ feeToPay: vi.fn(), startPayment: vi.fn() }));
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
    vi.mocked(feeToPay).mockResolvedValue({ status: "resolved", amountPence: 4200 });
    vi.mocked(startPayment).mockResolvedValue({ status: "redirect", nextUrl: NEXT_URL });
    // No payment has succeeded, which is the only state this page serves.
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
  });

  it("should send an applicant whose payment already succeeded to their confirmation, not the fee", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(302, "/confirmation");
    expect(render).not.toHaveBeenCalled();
    // The fee is not even asked for: quoting an amount for a paid application invites a second payment.
    expect(feeToPay).not.toHaveBeenCalled();
  });

  it("should refuse to start a second payment when one has already succeeded", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect } = context(submitted());

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/confirmation");
    expect(startPayment).not.toHaveBeenCalled();
  });

  it("should send an applicant whose payment is still being checked to the holding page", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("checking");
    const { req, res, redirect, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(302, "/payment-pending");
    expect(render).not.toHaveBeenCalled();
  });

  it("should show the fee the API resolved, formatted as sterling", async () => {
    const { req, res, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(model(render).feeSentence).toBe("The fee for this application is £42.00.");
  });

  it("should display whatever amount the API returns, so no fee is fixed in this repo", async () => {
    vi.mocked(feeToPay).mockResolvedValue({ status: "resolved", amountPence: 12_345 });
    const { req, res, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(model(render).feeSentence).toBe("The fee for this application is £123.45.");
  });

  it("should send an applicant with nothing submitted back to the summary", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("no-application");
    vi.mocked(feeToPay).mockResolvedValue({ status: "not-submitted" });
    const { req, res, redirect, render } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(302, "/check-answers");
    expect(render).not.toHaveBeenCalled();
  });

  it("should offer only a retry, with no payment button, when the fee could not be resolved", async () => {
    vi.mocked(feeToPay).mockResolvedValue({ status: "failed", error: { kind: "unavailable", message: "down" } });
    const { req, res, render } = context(submitted());

    await GET(req, res, vi.fn());

    expect(model(render).feeSentence).toBeNull();
    expect(model(render).errors).toEqual([
      {
        text: "We could not reach the payment service. Try again in a few minutes. Your application has been sent and is waiting for payment.",
        href: "#try-again"
      }
    ]);
  });

  it("should redirect to the URL the API returned, with a 303 so a reload cannot start a second payment", async () => {
    const { req, res, redirect } = context(submitted());

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, NEXT_URL);
  });

  it("should tell the API where to send the applicant back to, absolute and empty of payment detail", async () => {
    const { req, res } = context(submitted());

    await POST(req, res, vi.fn());

    expect(startPayment).toHaveBeenCalledWith(req.session.deedPollJourney, "https://deed-poll.test/payment-return");
  });

  it("should bind the application to the browser as the applicant leaves for the card page", async () => {
    // Set here because this is the last request before the session's 24 minutes start running down
    // against GOV.UK Pay's 90. Without it an applicant who pauses comes back to an empty journey.
    const { req, res, cookie } = context(submitted());

    await POST(req, res, vi.fn());

    expect(cookie).toHaveBeenCalledWith("deed_poll_payment_binding", expect.any(String), expect.objectContaining({ httpOnly: true, path: "/payment-return" }));
  });

  it("should carry only the application id in that binding, not the applicant's answers", async () => {
    const { req, res, cookie } = context(submitted());

    await POST(req, res, vi.fn());

    const [, value] = cookie.mock.calls[0];
    const [payload] = (value as string).split(".");
    expect(JSON.parse(Buffer.from(payload as string, "base64url").toString("utf8"))).toEqual({ id: "app-1", exp: expect.any(Number) });
  });

  it("should not bind anything when the payment could not be started", async () => {
    vi.mocked(startPayment).mockResolvedValue({ status: "failed", error: { kind: "unavailable", message: "down" } });
    const { req, res, cookie } = context(submitted());

    await POST(req, res, vi.fn());

    expect(cookie).not.toHaveBeenCalled();
  });

  it("should give the holding page a fresh allowance of checks for each attempt", async () => {
    const state = { ...submitted(), paymentChecks: 9 };
    const { req, res } = context(state);

    await POST(req, res, vi.fn());

    expect(state.paymentChecks).toBeUndefined();
  });

  it("should ask what the payment's status is when the API refuses to start another one", async () => {
    vi.mocked(startPayment).mockResolvedValue({ status: "resolve-status" });
    const { req, res, redirect } = context(submitted());

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/payment-return");
  });

  it("should keep the applicant on the page with a retry when the payment could not be started", async () => {
    vi.mocked(startPayment).mockResolvedValue({ status: "failed", error: { kind: "timeout", message: "no answer" } });
    const { req, res, render, redirect } = context(submitted());

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render)).toMatchObject({ feeSentence: null, tryAgainHref: "/pay" });
    expect(model(render).errors[0].text).toContain("did not respond in time");
  });

  it("should never render what the API said, only its own copy", async () => {
    vi.mocked(startPayment).mockResolvedValue({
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
    // The amount reads the same in both languages, so a Welsh applicant and the card page agree.
    expect(model(render).feeSentence).toBe("Y ffi ar gyfer y cais hwn yw £42.00.");
  });
});

function context(state: JourneyState, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: { deedPollJourney: state },
    body: {},
    query: {},
    protocol: "https",
    get: (header: string) => (header === "host" ? "deed-poll.test" : undefined)
  } as unknown as Request;
  const cookie = vi.fn();
  const res = { render, redirect, cookie, locals } as unknown as Response;
  return { req, res, render, redirect, cookie };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface ViewModel {
  title: string;
  feeSentence: string | null;
  tryAgainHref: string;
  errors: { text: string; href: string }[];
}

/** A journey whose application has been created and submitted at the API. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}
