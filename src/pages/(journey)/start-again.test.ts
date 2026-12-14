import { deleteDraft } from "@hmcts/deed-poll-api-client";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { POST } from "./start-again.js";

vi.mock("@hmcts/deed-poll-api-client");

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

  it("should delete the open draft before clearing the journey", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });
    const { req, res, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } }, save: (cb: () => void) => cb() });

    await POST(req, res, vi.fn());

    expect(deleteDraft).toHaveBeenCalledWith("d-1", "tok", expect.anything());
    expect(session.deedPollJourney).toBeUndefined();
  });

  it("should keep the open draft but clear the journey when the dashboard asks to start a new application", async () => {
    vi.mocked(deleteDraft).mockClear();
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    const save = vi.fn((cb: () => void) => cb());
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } }, eligibility: { nationality: "British citizen" }, save });
    Object.assign(req, { body: { _keepDraft: "keep" } });

    await POST(req, res, vi.fn());

    expect(deleteDraft).not.toHaveBeenCalled();
    expect(session.deedPollJourney).toBeUndefined();
    expect(session.eligibility).toBeUndefined();
    expect(save).toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
  });

  it("should show the problem page rather than start a new application when the session cannot be saved", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    const save = vi.fn((cb: (error?: Error) => void) => cb(new Error("redis is down")));
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } }, save });
    Object.assign(req, { body: { _keepDraft: "keep" } });

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(logged).toHaveBeenCalledWith("Could not save the session on starting again");
    logged.mockRestore();
  });

  it("should not delete a filed application, which is the api's record", async () => {
    vi.mocked(deleteDraft).mockClear();
    const { req, res, session } = context({ answers: {}, visited: [], applicationId: "d-1", reference: "DP-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } }, save: (cb: () => void) => cb() });

    await POST(req, res, vi.fn());

    expect(deleteDraft).not.toHaveBeenCalled();
  });

  it("should keep the journey and send the citizen to their applications when the open draft holds a payment", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "conflict", code: "HOLDS_PAYMENT", status: 409, message: "409" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } }, save: (cb: () => void) => cb() });

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/applications?notDeleted=holds-payment");
    expect(res.status).not.toHaveBeenCalled();
    expect(session.deedPollJourney).toEqual({ answers: {}, visited: [], applicationId: "d-1" });
    logged.mockRestore();
  });

  it("should keep the journey and show the problem page when the draft cannot be deleted", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } }, save: (cb: () => void) => cb() });

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(session.deedPollJourney).toEqual({ answers: {}, visited: [], applicationId: "d-1" });
    logged.mockRestore();
  });
});

function context(journey: Record<string, unknown>, destroyError?: Error) {
  const redirect = vi.fn();
  const destroy = vi.fn((callback: (error?: Error) => void) => callback(destroyError));
  const session = { deedPollJourney: journey, destroy } as unknown as Record<string, unknown> & { destroy: typeof destroy };
  const req = { session } as unknown as Request;
  const render = vi.fn();
  const res = { redirect, render, locals: {}, status: vi.fn(() => ({ render })) } as unknown as Response;

  return { req, res, redirect, destroy, session };
}
