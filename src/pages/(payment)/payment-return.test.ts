import type { JourneyState } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET } from "./payment-return.js";

describe("payment return with no draft id", () => {
  it("should send the citizen to the session's own return path", async () => {
    const { req, res, redirect } = context({ answers: {}, visited: [], applicationId: "app-1" });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/payment-return/app-1");
  });

  it("should send a session with no draft to check your answers", async () => {
    const { req, res, redirect } = context({ answers: {}, visited: [] });

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
  });
});

function context(state: JourneyState) {
  const redirect = vi.fn();
  const req = { session: { deedPollJourney: state }, query: {} } as unknown as Request;
  const res = { redirect, locals: {} } as unknown as Response;
  return { req, res, redirect };
}
