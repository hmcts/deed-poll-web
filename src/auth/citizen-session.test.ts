import type { Request } from "express";
import type { Session } from "express-session";
import { afterEach, describe, expect, it, vi } from "vitest";
import { endSession, signedInCitizen, signIn, startFlow, takeFlow, touchLastSeen } from "./citizen-session.js";

const FLOW = { codeVerifier: "v", state: "s", returnTo: "/journeytype" };
const CITIZEN = { uid: "uid-1", roles: ["citizen"], accessToken: "a", idToken: "i", expiresAt: 2_000 };

afterEach(() => {
  vi.useRealTimers();
});

describe("the sign-in flow", () => {
  it("should hand back the flow once, so a callback URL cannot be redeemed twice", () => {
    const session = {} as Session;
    startFlow(session, FLOW);

    expect(takeFlow(session)).toEqual(FLOW);
    expect(takeFlow(session)).toBeUndefined();
  });

  it("should not count a flow in progress as a signed-in citizen", () => {
    const session = {} as Session;
    startFlow(session, FLOW);

    expect(signedInCitizen(session)).toBeUndefined();
  });
});

describe("signIn", () => {
  it("should start a new session holding the citizen and nothing from before sign-in", async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(1_000_000);
    const req = fakeRequest({ deedPollJourney: { answers: { planted: "yes" } }, csrfToken: "old" });

    await signIn(req, CITIZEN);

    expect(req.regenerated).toBe(true);
    expect(req.session).toEqual({
      citizenSignIn: { citizen: { uid: "uid-1", accessToken: "a", idToken: "i", expiresAt: 2_000, authenticatedAt: 1_000, lastSeenAt: 1_000 } }
    });
    expect(req.saved).toBe(true);
  });

  it("should carry the eligibility answer across sign-in, and nothing else", async () => {
    const req = fakeRequest({ eligibility: { nationality: "Commonwealth citizen" }, deedPollJourney: { answers: { planted: "yes" } } });

    await signIn(req, CITIZEN);

    expect(req.session).toMatchObject({ eligibility: { nationality: "Commonwealth citizen" } });
    expect(req.session).not.toHaveProperty("deedPollJourney");
  });

  it("should not carry an eligibility answer that is not one of the options", async () => {
    const req = fakeRequest({ eligibility: { nationality: "planted" } });

    await signIn(req, CITIZEN);

    expect(req.session).not.toHaveProperty("eligibility");
  });

  it("should not keep the roles, which nothing decides anything from", async () => {
    const req = fakeRequest({});

    await signIn(req, CITIZEN);

    expect(signedInCitizen(req.session)).not.toHaveProperty("roles");
  });

  it("should fail rather than sign in when the session cannot be regenerated", async () => {
    const req = fakeRequest({}, new Error("store down"));

    await expect(signIn(req, CITIZEN)).rejects.toThrow("store down");
    expect(signedInCitizen(req.session)).toBeUndefined();
  });
});

describe("touchLastSeen and endSession", () => {
  it("should move only the activity time", async () => {
    const req = fakeRequest({});
    await signIn(req, CITIZEN);
    const before = signedInCitizen(req.session);

    touchLastSeen(req.session, 9_999);

    expect(signedInCitizen(req.session)).toEqual({ ...before, lastSeenAt: 9_999 });
  });

  it("should destroy the session and hand back the ID token IDAM's end-session needs", async () => {
    const req = fakeRequest({});
    await signIn(req, CITIZEN);
    const destroy = vi.fn((callback: (error?: Error) => void) => callback());
    Object.defineProperty(req.session, "destroy", { value: destroy });

    await expect(endSession(req)).resolves.toBe("i");
    expect(destroy).toHaveBeenCalled();
  });
});

/** A request whose `regenerate` swaps in an empty session object, as express-session's does. */
function fakeRequest(contents: Record<string, unknown>, regenerateError?: Error): Request & { session: Session; regenerated: boolean; saved: boolean } {
  const req = { regenerated: false, saved: false } as unknown as Request & { session: Session; regenerated: boolean; saved: boolean };
  const withMethods = (data: Record<string, unknown>): Session => {
    const session = { ...data } as unknown as Session;
    Object.defineProperties(session, {
      regenerate: {
        value: (callback: (error?: Error) => void) => {
          if (regenerateError) return callback(regenerateError);
          req.session = withMethods({});
          req.regenerated = true;
          callback();
        }
      },
      save: {
        value: (callback: (error?: Error) => void) => {
          req.saved = true;
          callback();
        }
      }
    });
    return session;
  };
  req.session = withMethods(contents);
  return req;
}
