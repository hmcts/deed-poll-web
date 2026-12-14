import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { respondToDraftFailure } from "../../journey/draft-failure.js";
import { openDraft, openDraftUploads } from "../../journey/draft-session.js";
import { payForJourney } from "../../payment/pay-for-application.js";
import { paymentOutcome } from "../../payment/payment-status.js";
import { GET, POST } from "./pay.js";

vi.mock("../../payment/pay-for-application.js", () => ({ payForJourney: vi.fn() }));
vi.mock("../../journey/draft-session.js", () => ({ openDraft: vi.fn(), openDraftUploads: vi.fn() }));
vi.mock("../../journey/draft-failure.js", () => ({ respondToDraftFailure: vi.fn() }));
// `resetPaymentChecks` is deliberately the real one — the test that asserts a fresh allowance reads the
// state it writes.
vi.mock("../../payment/payment-status.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../payment/payment-status.js")>()),
  paymentOutcome: vi.fn()
}));

const NEXT_URL = "https://card.test/pay/RC-1";

describe("pay", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(payForJourney).mockResolvedValue({ status: "redirect", nextUrl: NEXT_URL });
    // The payment ended unpaid, which is the only state another attempt may start from.
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
    vi.mocked(openDraft).mockResolvedValue({ ok: true });
    vi.mocked(openDraftUploads).mockResolvedValue({ ok: true });
  });

  describe("GET", () => {
    it("should send the citizen to check your answers, because there is no fee page", async () => {
      const { req, res, redirect, render } = context(unpaid());

      await GET(req, res, vi.fn());

      expect(redirect).toHaveBeenCalledWith("/check-answers");
      expect(render).not.toHaveBeenCalled();
      expect(payForJourney).not.toHaveBeenCalled();
    });
  });

  describe("POST", () => {
    it("should redirect to the URL the API returned, with a 303 so a reload cannot start a second payment", async () => {
      const { req, res, redirect } = context(unpaid());

      await POST(req, res, vi.fn());

      expect(payForJourney).toHaveBeenCalledWith(req.session);
      expect(redirect).toHaveBeenCalledWith(303, NEXT_URL);
    });

    it("should read the draft's answers before starting, because the completeness check reads them", async () => {
      const { req, res } = context(unpaid());
      vi.mocked(payForJourney).mockImplementation(async () => {
        expect(openDraft).toHaveBeenCalledWith(req);
        return { status: "redirect", nextUrl: NEXT_URL };
      });

      await POST(req, res, vi.fn());

      expect(payForJourney).toHaveBeenCalledTimes(1);
    });

    it("should start no payment when the draft cannot be read, and show the draft failure", async () => {
      vi.mocked(openDraft).mockResolvedValue({ ok: false, failure: "unavailable" });
      const { req, res, redirect } = context(unpaid());

      await POST(req, res, vi.fn());

      expect(respondToDraftFailure).toHaveBeenCalledWith("unavailable", req, res);
      expect(payForJourney).not.toHaveBeenCalled();
      expect(redirect).not.toHaveBeenCalled();
    });

    it("should read the draft's files from the api before starting, because the evidence gate reads them", async () => {
      const { req, res } = context(unpaid());
      vi.mocked(payForJourney).mockImplementation(async () => {
        expect(openDraftUploads).toHaveBeenCalledWith(req);
        return { status: "redirect", nextUrl: NEXT_URL };
      });

      await POST(req, res, vi.fn());

      expect(payForJourney).toHaveBeenCalledTimes(1);
    });

    it("should start no payment when the draft's files cannot be listed, and show the unavailable page", async () => {
      vi.mocked(openDraftUploads).mockResolvedValue({ ok: false, failure: "unavailable" });
      const { req, res, redirect } = context(unpaid());

      await POST(req, res, vi.fn());

      expect(respondToDraftFailure).toHaveBeenCalledWith("unavailable", req, res);
      expect(payForJourney).not.toHaveBeenCalled();
      expect(redirect).not.toHaveBeenCalled();
    });

    it("should give the holding page a fresh allowance of checks for each attempt", async () => {
      const state = { ...unpaid(), paymentChecks: 9 };
      const { req, res } = context(state);

      await POST(req, res, vi.fn());

      expect(state.paymentChecks).toBeUndefined();
    });

    it("should send a session with no draft back to check your answers", async () => {
      const { req, res, redirect } = context({ answers: {}, visited: [] });

      await POST(req, res, vi.fn());

      expect(redirect).toHaveBeenCalledWith(303, "/check-answers");
      expect(paymentOutcome).not.toHaveBeenCalled();
      expect(openDraft).not.toHaveBeenCalled();
      expect(payForJourney).not.toHaveBeenCalled();
    });

    it.each([
      ["paid", "/payment-return/app-1"],
      ["checking", "/payment-pending"],
      ["no-payment", "/check-answers"],
      ["no-application", "/payment-return/app-1"]
    ] as const)("should start no payment when the last one is %s, and go to %s", async (outcome, destination) => {
      vi.mocked(paymentOutcome).mockResolvedValue(outcome);
      const { req, res, redirect } = context(unpaid());

      await POST(req, res, vi.fn());

      expect(redirect).toHaveBeenCalledWith(303, destination);
      expect(openDraft).not.toHaveBeenCalled();
      expect(payForJourney).not.toHaveBeenCalled();
    });

    it("should ask about the payment under the citizen's own token", async () => {
      const { req, res } = context(unpaid());

      await POST(req, res, vi.fn());

      expect(paymentOutcome).toHaveBeenCalledWith(expect.objectContaining({ applicationId: "app-1" }), "citizen-token");
    });

    it.each([
      [{ status: "already-paid", applicationId: "app-1" }, "/payment-return/app-1"],
      [{ status: "submitted" }, "/confirmation"],
      [{ status: "blocked", blocker: { kind: "incomplete" } }, "/check-answers"],
      [{ status: "not-found" }, "/check-answers"],
      [{ status: "unavailable" }, "/payment-unavailable"],
      [{ status: "failed", error: { kind: "timeout", message: "no answer" } }, "/payment-unavailable"]
    ] as const)("should send a start that answers %o to %s", async (outcome, destination) => {
      vi.mocked(payForJourney).mockResolvedValue(outcome as Awaited<ReturnType<typeof payForJourney>>);
      const { req, res, redirect, render } = context(unpaid());

      await POST(req, res, vi.fn());

      expect(redirect).toHaveBeenCalledWith(303, destination);
      expect(render).not.toHaveBeenCalled();
    });
  });
});

describe("pay payment-started events", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.mocked(paymentOutcome).mockResolvedValue("not-paid");
    vi.mocked(openDraft).mockResolvedValue({ ok: true });
  });

  it.each([
    ["handed-over", { status: "redirect", nextUrl: NEXT_URL } as const],
    ["already-paid", { status: "already-paid", applicationId: "app-1" } as const]
  ])("should log one %s payment start naming the route, and neither the draft, the card page nor the token", async (reason, outcome) => {
    vi.mocked(payForJourney).mockResolvedValue(outcome);
    const { req, res } = context(unpaid());
    Object.assign(req, { route: { path: "/pay" } });

    await POST(req, res, vi.fn());

    expect(vi.mocked(console.info).mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([{ securityEvent: "payment-started", reason, route: "/pay" }]);
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    for (const value of ["app-1", "card.test", "RC-1", "citizen-token"]) expect(logged).not.toContain(value);
  });
});

function context(state: JourneyState) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: { deedPollJourney: state, citizenSignIn: { citizen: { accessToken: "citizen-token" } } },
    body: {},
    query: {}
  } as unknown as Request;
  const res = { render, redirect, locals: {} } as unknown as Response;
  return { req, res, render, redirect };
}

/** A journey holding a draft whose payment ended unpaid. */
function unpaid(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1" };
}
