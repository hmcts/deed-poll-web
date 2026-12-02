import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { POST } from "./start-again.js";

describe("start-again", () => {
  it("should destroy the session and send the applicant to the first page", async () => {
    const { req, res, redirect, destroy } = context({ answers: { ajnewname_text_1: "Ada" }, visited: [], applicationId: "app-1", reference: "DP-1" });

    await POST(req, res, vi.fn());

    expect(destroy).toHaveBeenCalled();
    // 303, so a reload of the confirmation page cannot re-post the abandonment.
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
  });

  it("should clear the journey even when the store refuses to destroy the session", async () => {
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "app-1", reference: "DP-1" }, new Error("redis is down"));
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);

    await POST(req, res, vi.fn());

    // Otherwise the applicant is returned to a first page that `createJourneyPage` redirects straight back
    // to the payment outcome, which is the dead end this route exists to remove.
    expect(session.deedPollJourney).toBeUndefined();
    expect(session.eligibility).toBeUndefined();
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("should keep a signed-in citizen signed in, and clear only the journey", async () => {
    const { req, res, redirect, destroy, session } = context({ answers: { ajnewname_text_1: "Ada" }, visited: [] });
    const save = vi.fn((callback: (error?: Error) => void) => callback());
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u" } }, eligibility: { nationality: "British citizen" }, save });

    await POST(req, res, vi.fn());

    expect(destroy).not.toHaveBeenCalled();
    expect(save).toHaveBeenCalled();
    expect(session.citizenSignIn).toEqual({ citizen: { uid: "u" } });
    expect(session.deedPollJourney).toBeUndefined();
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
  });
});

function context(journey: Record<string, unknown>, destroyError?: Error) {
  const redirect = vi.fn();
  const destroy = vi.fn((callback: (error?: Error) => void) => callback(destroyError));
  const session = { deedPollJourney: journey, destroy } as unknown as Record<string, unknown> & { destroy: typeof destroy };
  const req = { session } as unknown as Request;
  const res = { redirect } as unknown as Response;

  return { req, res, redirect, destroy, session };
}
