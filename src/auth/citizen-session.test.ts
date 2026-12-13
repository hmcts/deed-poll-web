import type { Request } from "express";
import express from "express";
import type { Session } from "express-session";
import session, { MemoryStore } from "express-session";
import request from "supertest";
import { afterEach, describe, expect, it, vi } from "vitest";
import { endSession, signedInCitizen, signIn, startAfresh, startFlow, takeFlow, touchLastSeen } from "./citizen-session.js";

const FLOW = { codeVerifier: "v", state: "s", returnTo: "/journeytype" };
const SIGNED_IN = { uid: "uid-1", accessToken: "a", expiresAt: 2_000, authenticatedAt: 1_000, lastSeenAt: 1_000 };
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

describe("startAfresh", () => {
  it("should start a new session holding only the citizen's sign-in", async () => {
    const req = fakeRequest({
      citizenSignIn: { citizen: SIGNED_IN, flow: { state: "s" } },
      deedPollJourney: { answers: { ajnewname_text_1: "Ada" }, applicationId: "d-1", paymentHandedOver: { applicationId: "d-1", at: 1 } },
      eligibility: { nationality: "British citizen" },
      csrfToken: "old"
    });

    await startAfresh(req);

    expect(req.regenerated).toBe(true);
    expect(req.session).toEqual({ citizenSignIn: { citizen: SIGNED_IN } });
    expect(req.saved).toBe(true);
  });

  it("should destroy the old record on a second try when the first destroy fails", async () => {
    const logger = { error: vi.fn() };
    const store = new MemoryStore();
    const destroy = store.destroy.bind(store);
    let attempts = 0;
    store.destroy = (sid, callback) => {
      attempts += 1;
      if (attempts === 1) return callback?.(new Error("store blip"));
      destroy(sid, callback);
    };
    const { app, oldCookie } = await signedInApp(store, (req) => startAfresh(req, logger));

    const restarted = await request(app).post("/start-again").set("Cookie", oldCookie);

    expect(restarted.status).toBe(200);
    expect(attempts).toBe(2);
    const records = Object.values(await allRecords(store));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ citizenSignIn: { citizen: SIGNED_IN } });
    expect(records[0]).not.toHaveProperty("deedPollJourney");
    expect(logger.error).toHaveBeenCalledWith("Could not regenerate the session on starting again");
    expect(logger.error).not.toHaveBeenCalledWith("Could not destroy the old session on starting again");
  });

  it("should empty the old record, sign-in included, and resolve, when the store cannot destroy it", async () => {
    const logger = { error: vi.fn() };
    const store = new MemoryStore();
    store.destroy = (_sid, callback) => callback?.(new Error("store down"));
    const { app, oldCookie } = await signedInApp(store, (req) => startAfresh(req, logger));

    const restarted = await request(app).post("/start-again").set("Cookie", oldCookie);

    expect(restarted.status).toBe(200);
    const records = Object.values(await allRecords(store));
    expect(records).toHaveLength(2);
    expect(records.filter((record) => Object.hasOwn(record as object, "citizenSignIn"))).toEqual([
      expect.objectContaining({ citizenSignIn: { citizen: SIGNED_IN } })
    ]);
    for (const record of records) {
      expect(record).not.toHaveProperty("deedPollJourney");
      expect(record).not.toHaveProperty("eligibility");
    }
    expect(logger.error).toHaveBeenCalledWith("Could not regenerate the session on starting again");
    expect(logger.error).toHaveBeenCalledWith("Could not destroy the old session on starting again");
  });

  it("should still resolve, and log, when the new session cannot be saved", async () => {
    const logger = { error: vi.fn() };
    const store = new MemoryStore();
    const { app, oldCookie } = await signedInApp(store, (req) => {
      store.set = (_sid, _session, callback) => callback?.(new Error("store down"));
      return startAfresh(req, logger);
    });

    const restarted = await request(app).post("/start-again").set("Cookie", oldCookie);

    expect(restarted.status).toBe(200);
    expect(logger.error).toHaveBeenCalledWith("Could not save the session on starting again");
  });

  it("should give the browser a new session id and remove the old id's record", async () => {
    const store = new MemoryStore();
    const app = express();
    app.use(session({ store, secret: "test", resave: false, saveUninitialized: false, name: "sid" }));
    app.get("/sign-in", (req, res) => {
      Object.assign(req.session, { citizenSignIn: { citizen: SIGNED_IN }, deedPollJourney: { answers: {}, visited: [], applicationId: "d-1" } });
      res.end();
    });
    app.post("/start-again", async (req, res) => {
      await startAfresh(req);
      res.end();
    });
    const signedIn = await request(app).get("/sign-in");
    const oldCookie = cookieOf(signedIn.headers["set-cookie"]);

    const restarted = await request(app).post("/start-again").set("Cookie", oldCookie);

    const newCookie = cookieOf(restarted.headers["set-cookie"]);
    expect(newCookie).not.toBe(oldCookie);
    const records = Object.values(await allRecords(store));
    expect(records).toHaveLength(1);
    expect(records[0]).toMatchObject({ citizenSignIn: { citizen: SIGNED_IN } });
    expect(records[0]).not.toHaveProperty("deedPollJourney");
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

/** An app whose `/sign-in` leaves a signed-in session holding a draft and its hand-over marker. */
async function signedInApp(store: MemoryStore, onStartAgain: (req: Request) => Promise<void>) {
  const app = express();
  app.use(session({ store, secret: "test", resave: false, saveUninitialized: false, name: "sid" }));
  app.get("/sign-in", (req, res) => {
    Object.assign(req.session, {
      citizenSignIn: { citizen: SIGNED_IN },
      deedPollJourney: { answers: {}, visited: [], applicationId: "d-1", paymentHandedOver: { applicationId: "d-1", at: 1 } },
      eligibility: { nationality: "British citizen" }
    });
    res.end();
  });
  app.post("/start-again", async (req, res) => {
    await onStartAgain(req);
    res.end();
  });
  const signedIn = await request(app).get("/sign-in");
  return { app, oldCookie: cookieOf(signedIn.headers["set-cookie"]) };
}

function cookieOf(header: string | string[] | undefined): string {
  const first = Array.isArray(header) ? header[0] : header;
  return (first ?? "").split(";")[0] ?? "";
}

function allRecords(store: MemoryStore): Promise<Record<string, unknown>> {
  return new Promise((resolve, reject) => store.all((error, sessions) => (error ? reject(error) : resolve(sessions ?? {}))));
}
