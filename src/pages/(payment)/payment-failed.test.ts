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

  it("should say no payment was taken, the answers are saved, and offer another attempt", async () => {
    const { req, res, render } = context(unpaid());

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("payment-failed", {
      title: "Your payment was not taken",
      body: "You have not been charged. Your answers are saved.",
      tryAgain: "Try again",
      // A POST, because `/pay` is POST-only and starts a new payment on the same draft.
      tryAgainAction: "/pay"
    });
  });

  it("should quote no reference, because nothing has been submitted yet", async () => {
    const { req, res, render } = context(unpaid());

    await GET(req, res, vi.fn());

    expect(model(render)).not.toHaveProperty("referenceSentence");
  });

  it("should ask about the payment under the citizen's own token", async () => {
    const { req, res } = context(unpaid());

    await GET(req, res, vi.fn());

    expect(paymentOutcome).toHaveBeenCalledWith(expect.objectContaining({ applicationId: "app-1" }), "citizen-token");
  });

  it("should send a session with no draft back to the summary", async () => {
    const { req, res, redirect, render } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
    expect(render).not.toHaveBeenCalled();
  });

  it("should not tell a citizen whose payment succeeded that it was not taken", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("paid");
    const { req, res, redirect, render } = context(unpaid());

    await GET(req, res, vi.fn());

    // The draft's return route, which submits: only it may.
    expect(redirect).toHaveBeenCalledWith("/payment-return/app-1");
    expect(render).not.toHaveBeenCalled();
  });

  it("should not assert a payment failed while nobody has an answer for it yet", async () => {
    vi.mocked(paymentOutcome).mockResolvedValue("checking");
    const { req, res, redirect, render } = context(unpaid());

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-pending");
    expect(render).not.toHaveBeenCalled();
  });

  it("should ask the API again on every visit, so a bookmark cannot assert a stale outcome", async () => {
    const { req, res } = context(unpaid());

    await GET(req, res, vi.fn());
    await GET(req, res, vi.fn());

    expect(paymentOutcome).toHaveBeenCalledTimes(2);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context(unpaid(), { locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ title: "Ni chymerwyd eich taliad", tryAgain: "Rhowch gynnig arall arni" });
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
function model(render: ReturnType<typeof vi.fn>): Record<string, unknown> {
  return render.mock.calls.at(-1)?.[1] as Record<string, unknown>;
}

/** A journey holding a draft whose payment ended unpaid. Pay comes before submit, so it has no reference. */
function unpaid(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1" };
}
