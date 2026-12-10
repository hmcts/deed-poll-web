import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endSession } from "../../../auth/citizen-session.js";
import { settlePaymentReturn } from "../../../payment/payment-return.js";
import { regenerateSession } from "../../../security/regenerate-session.js";
import { GET } from "./[draftId].js";

vi.mock("../../../payment/payment-return.js", () => ({ settlePaymentReturn: vi.fn() }));
vi.mock("../../../security/regenerate-session.js", () => ({ regenerateSession: vi.fn() }));
vi.mock("../../../auth/citizen-session.js", () => ({ endSession: vi.fn() }));

describe("payment return for a draft", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should settle the return for the draft id in the path", async () => {
    vi.mocked(settlePaymentReturn).mockResolvedValue({ kind: "redirect", path: "/payment-pending" });
    const { req, res } = context();

    await GET(req, res, vi.fn());

    expect(settlePaymentReturn).toHaveBeenCalledWith(req.session, "app-1");
  });

  it("should follow the redirect it is given, with a 303", async () => {
    vi.mocked(settlePaymentReturn).mockResolvedValue({ kind: "redirect", path: "/payment-failed" });
    const { req, res, redirect, render } = context();

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/payment-failed");
    expect(render).not.toHaveBeenCalled();
  });

  it("should give a submitted session a new id before confirming it", async () => {
    vi.mocked(settlePaymentReturn).mockResolvedValue({ kind: "submitted" });
    const { req, res, redirect } = context();

    await GET(req, res, vi.fn());

    expect(regenerateSession).toHaveBeenCalledWith(req);
    expect(redirect).toHaveBeenCalledWith(303, "/confirmation");
    expect(vi.mocked(regenerateSession).mock.invocationCallOrder[0]).toBeLessThan(redirect.mock.invocationCallOrder[0]);
  });

  it("should send a signed-out citizen to sign in and straight back to this return path", async () => {
    vi.mocked(settlePaymentReturn).mockResolvedValue({ kind: "signed-out" });
    const { req, res, redirect } = context();

    await GET(req, res, vi.fn());

    expect(endSession).toHaveBeenCalledWith(req);
    expect(redirect).toHaveBeenCalledWith(303, `/login?returnTo=${encodeURIComponent("/payment-return/app-1")}`);
  });
});

function context() {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: {}, params: { draftId: "app-1" }, originalUrl: "/payment-return/app-1" } as unknown as Request;
  const res = { render, redirect, locals: {} } as unknown as Response;
  return { req, res, render, redirect };
}
