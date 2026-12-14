import { deleteDraft } from "@hmcts/deed-poll-api-client";
import { getJourney } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signedInCitizen, startAfresh } from "../../auth/citizen-session.js";
import { endAndLandOnTimedOut } from "../../auth/session-lifetime.js";
import { POST } from "./start-again.js";

vi.mock("@hmcts/deed-poll-api-client");
vi.mock("../../auth/citizen-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../auth/citizen-session.js")>()),
  startAfresh: vi.fn(async () => undefined)
}));
vi.mock("../../auth/session-lifetime.js", () => ({ endAndLandOnTimedOut: vi.fn(async () => undefined) }));

describe("start-again", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should destroy the session and send the applicant to the first page", async () => {
    const { req, res, redirect, destroy } = context({ answers: { ajnewname_text_1: "Ada" }, visited: [], applicationId: "app-1", reference: "DP-1" });

    await POST(req, res, vi.fn());

    expect(destroy).toHaveBeenCalled();
    expect(startAfresh).not.toHaveBeenCalled();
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
    expect(startAfresh).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalled();
    logged.mockRestore();
  });

  it("should keep a signed-in citizen signed in on a new session that carries only the sign-in", async () => {
    const { req, res, redirect, destroy, session } = context({ answers: { ajnewname_text_1: "Ada" }, visited: [] });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u" } }, eligibility: { nationality: "British citizen" } });

    await POST(req, res, vi.fn());

    // Not destroyed outright, which would sign the citizen out; `startAfresh` regenerates instead.
    expect(destroy).not.toHaveBeenCalled();
    expect(startAfresh).toHaveBeenCalledWith(req);
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
  });

  it("should delete the open draft before starting afresh", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });
    const { req, res, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } } });

    await POST(req, res, vi.fn());

    expect(deleteDraft).toHaveBeenCalledWith("d-1", "tok", expect.anything());
    expect(vi.mocked(deleteDraft).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(startAfresh).mock.invocationCallOrder[0] ?? 0);
  });

  it("should start afresh when the draft is already gone", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "gone" } });
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } } });

    await POST(req, res, vi.fn());

    expect(startAfresh).toHaveBeenCalledWith(req);
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
  });

  it("should delete a married minor's draft and start a new journey holding no answers when posted from /apply-as-an-adult", async () => {
    // The exit page's form posts no `_keepDraft`, so this is the ordinary signed-in branch. The real `startAfresh`
    // runs here, over a session double whose `regenerate` hands back an empty record as express-session does.
    const actual = await vi.importActual<typeof import("../../auth/citizen-session.js")>("../../auth/citizen-session.js");
    vi.mocked(startAfresh).mockImplementationOnce((request) => actual.startAfresh(request));
    vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });
    const minorAnswers = { journeytype_radios_1: "Minor", minorsnewname_text_1: "Ada", minorsmaritalstatus_radios_1: "Yes" };
    const { req, res, redirect, session } = context({ answers: minorAnswers, visited: [], applicationId: "d-1" });
    Object.assign(session, {
      citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } },
      regenerate: (callback: (error?: Error) => void) => {
        Object.assign(req, { session: { save: (done: (error?: Error) => void) => done() } });
        callback();
      }
    });
    Object.assign(req, { body: { _csrf: "token" } });

    await POST(req, res, vi.fn());

    expect(deleteDraft).toHaveBeenCalledWith("d-1", "tok", expect.anything());
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
    expect(req.session).not.toBe(session);
    expect(getJourney(req.session).answers).toEqual({});
    expect(getJourney(req.session).applicationId).toBeUndefined();
    expect(signedInCitizen(req.session)?.uid).toBe("u");
  });

  it("should keep the open draft but start afresh when the dashboard asks to start a new application", async () => {
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } } });
    Object.assign(req, { body: { _keepDraft: "keep" } });

    await POST(req, res, vi.fn());

    expect(deleteDraft).not.toHaveBeenCalled();
    // A new session id even here, so a delayed write cannot reopen the kept draft's payment hand-over (OWASP D2).
    expect(startAfresh).toHaveBeenCalledWith(req);
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
  });

  it("should not delete a filed application, which is the api's record", async () => {
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1", reference: "DP-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } } });

    await POST(req, res, vi.fn());

    expect(deleteDraft).not.toHaveBeenCalled();
    // Still started afresh, or the browser stays locked to the confirmation page.
    expect(startAfresh).toHaveBeenCalledWith(req);
    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
  });

  it("should keep the journey and send the citizen to their applications when the open draft holds a payment", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "conflict", code: "HOLDS_PAYMENT", status: 409, message: "409" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } } });

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/applications?notDeleted=holds-payment");
    expect(res.status).not.toHaveBeenCalled();
    expect(session.deedPollJourney).toEqual({ answers: {}, visited: [], applicationId: "d-1" });
    expect(startAfresh).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("should end the session, without starting afresh, when the api no longer accepts the citizen's sign-in", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "unauthorized", message: "expired" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } } });

    await POST(req, res, vi.fn());

    expect(endAndLandOnTimedOut).toHaveBeenCalledWith(req, res, "token-refused");
    expect(startAfresh).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("should keep the journey and the session, and show the problem page, when the draft cannot be deleted", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, session } = context({ answers: {}, visited: [], applicationId: "d-1" });
    Object.assign(session, { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } } });

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(503);
    expect(session.deedPollJourney).toEqual({ answers: {}, visited: [], applicationId: "d-1" });
    expect(startAfresh).not.toHaveBeenCalled();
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
