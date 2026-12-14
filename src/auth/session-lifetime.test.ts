import type { NextFunction, Request, Response } from "express";
import type { SessionData } from "express-session";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endSession } from "./citizen-session.js";
import { endSessionUrl } from "./idam.js";
import { ABSOLUTE_SECONDS, endAndLandOnTimedOut, IDLE_SECONDS, sessionLifetime, sessionStoreTtl } from "./session-lifetime.js";

vi.mock("./idam.js", () => ({ endSessionUrl: vi.fn() }));
vi.mock("./citizen-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("./citizen-session.js")>()),
  endSession: vi.fn()
}));

const NOW = 1_800_000_000;

beforeEach(() => {
  vi.clearAllMocks();
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(NOW * 1000);
  vi.mocked(endSession).mockResolvedValue("id-token");
  vi.mocked(endSessionUrl).mockResolvedValue("https://idam.example/o/endSession?x");
});

afterEach(() => {
  vi.useRealTimers();
});

describe("sessionLifetime", () => {
  it("should let an active session through", async () => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - 30 }));

    await sessionLifetime()(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(endSession).not.toHaveBeenCalled();
  });

  it("should end a session idle for 24 minutes here, then at IDAM, then on the timed-out page", async () => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - IDLE_SECONDS }));

    await sessionLifetime()(req, res, next);

    expect(endSession).toHaveBeenCalledWith(req);
    expect(endSessionUrl).toHaveBeenCalledWith(expect.anything(), "id-token", "/session-timed-out");
    expect(res.redirect).toHaveBeenCalledWith(303, "https://idam.example/o/endSession?x");
    expect(next).not.toHaveBeenCalled();
  });

  it("should end a session at the absolute limit however active it is", async () => {
    const { req, res, next } = context(citizen({ authenticatedAt: NOW - ABSOLUTE_SECONDS, lastSeenAt: NOW - 1, expiresAt: NOW + 3600 }));

    await sessionLifetime()(req, res, next);

    expect(endSession).toHaveBeenCalled();
  });

  it("should end a session when its access token expires, sooner than the absolute limit", async () => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - 1, expiresAt: NOW }));

    await sessionLifetime()(req, res, next);

    expect(endSession).toHaveBeenCalled();
  });

  it("should still end the session locally when IDAM cannot be discovered", async () => {
    vi.mocked(endSessionUrl).mockResolvedValue(undefined);
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - IDLE_SECONDS }));

    await sessionLifetime()(req, res, next);

    expect(endSession).toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(303, "/session-timed-out");
  });

  it("should record activity on a journey page, at most once a minute", async () => {
    const stale = context(citizen({ lastSeenAt: NOW - 61 }));
    const fresh = context(citizen({ lastSeenAt: NOW - 10 }));

    await sessionLifetime()(stale.req, stale.res, stale.next);
    await sessionLifetime()(fresh.req, fresh.res, fresh.next);

    expect(lastSeen(stale.req)).toBe(NOW);
    expect(lastSeen(fresh.req)).toBe(NOW - 10);
  });

  it("should not count a public page as activity", async () => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - 120 }), "/");

    await sessionLifetime()(req, res, next);

    expect(lastSeen(req)).toBe(NOW - 120);
  });

  it.each(["/logout", "/signed-out", "/session-timed-out"])("should leave %s alone, so an ending session can finish", async (path) => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - IDLE_SECONDS }), path);

    await sessionLifetime()(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(endSession).not.toHaveBeenCalled();
  });

  it.each([
    ["a subresource", { "sec-fetch-mode": "no-cors" }],
    ["a fetch", { "sec-fetch-mode": "cors" }],
    ["a prefetch", { "sec-fetch-mode": "navigate", "sec-purpose": "prefetch" }]
  ])("should leave a timed-out session for the next navigation when %s arrives first", async (_kind, headers) => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - IDLE_SECONDS }), "/journeytype", "GET", headers);

    await sessionLifetime()(req, res, next);

    expect(endSession).not.toHaveBeenCalled();
    expect(res.sendStatus).toHaveBeenCalledWith(401);
    expect(next).not.toHaveBeenCalled();
  });

  it.each(["/favicon.ico", "/assets/css/index.css", "/health/readiness"])("should never end a session on %s", async (path) => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - IDLE_SECONDS }), path);

    await sessionLifetime()(req, res, next);

    expect(endSession).not.toHaveBeenCalled();
  });

  it("should end a timed-out session on a form post, and on a navigation from an older browser that sends no fetch headers", async () => {
    const post = context(citizen({ lastSeenAt: NOW - IDLE_SECONDS }), "/journeytype", "POST", { "sec-fetch-mode": "navigate" });
    const old = context(citizen({ lastSeenAt: NOW - IDLE_SECONDS }), "/journeytype", "GET", {});

    await sessionLifetime()(post.req, post.res, post.next);
    await sessionLifetime()(old.req, old.res, old.next);

    expect(endSession).toHaveBeenCalledTimes(2);
  });

  it("should not count a background request as activity", async () => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - 120 }), "/journeytype", "GET", { "sec-fetch-mode": "cors" });

    await sessionLifetime()(req, res, next);

    expect(lastSeen(req)).toBe(NOW - 120);
  });

  it("should send a slow payer back through sign-in to their payment return, leaving IDAM's session alone", async () => {
    const { req, res, next } = context(payingFor("x", NOW - IDLE_SECONDS), "/payment-return/x");
    (req as unknown as { originalUrl: string }).originalUrl = "/payment-return/x";

    await sessionLifetime()(req, res, next);

    expect(endSession).toHaveBeenCalledWith(req);
    expect(endSessionUrl).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(303, `/login?returnTo=${encodeURIComponent("/payment-return/x")}`);
  });

  it.each([
    ["holds no draft", citizen({ lastSeenAt: NOW - IDLE_SECONDS }), "/payment-return/x"],
    ["sent a different draft to Pay", payingFor("y", NOW - IDLE_SECONDS), "/payment-return/x"],
    ["has the draft open from its page saves but never went to Pay", payingFor("x", undefined), "/payment-return/x"],
    // Activity after the hand-over must not stretch the window: it is Pay's, and it runs from the card page.
    [
      "went to Pay longer ago than Pay keeps a card page, however recently it was active",
      payingFor("x", NOW - 90 * 60, NOW - IDLE_SECONDS),
      "/payment-return/x"
    ],
    // Pay's outcome is already on the session, and the shortcut would only sign a shared browser back in.
    [
      "has already submitted the draft it paid for",
      payingFor("x", NOW - IDLE_SECONDS, NOW - IDLE_SECONDS, { reference: "KBDP2026-000123" }),
      "/payment-return/x"
    ],
    // A draft read answering 404 drops the id, and the next page save creates another, which never went to Pay.
    [
      "has replaced the draft it sent to Pay",
      payingFor("x", NOW - IDLE_SECONDS, NOW - IDLE_SECONDS, { paymentHandedOver: { applicationId: "old", at: NOW - IDLE_SECONDS } }),
      "/payment-return/x"
    ]
  ])("should end IDAM's session too on a payment return from a session that %s", async (_case, session, path) => {
    // Otherwise anyone at an abandoned browser could type a return path and be signed straight back in.
    const { req, res, next } = context(session, path);

    await sessionLifetime()(req, res, next);

    expect(endSessionUrl).toHaveBeenCalledWith(expect.anything(), "id-token", "/session-timed-out");
    expect(res.redirect).toHaveBeenCalledWith(303, "https://idam.example/o/endSession?x");
  });

  it("should time out the bare /payment-return like any page, because it carries no draft to come back to", async () => {
    const { req, res, next } = context(citizen({ lastSeenAt: NOW - IDLE_SECONDS }), "/payment-return");

    await sessionLifetime()(req, res, next);

    expect(endSessionUrl).toHaveBeenCalledWith(expect.anything(), "id-token", "/session-timed-out");
  });

  it("should pass a visitor who is not signed in straight through", async () => {
    const { req, res, next } = context({});

    await sessionLifetime()(req, res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe("session-timeout events", () => {
  const PERSONAL = ["uid-77", "access-token-77", "id-token-77", "draft-77", "sess-77", "203.0.113.9"];

  beforeEach(() => {
    vi.spyOn(console, "info").mockImplementation(() => {});
  });

  it.each([
    ["idle-limit", { lastSeenAt: NOW - IDLE_SECONDS }],
    ["absolute-limit", { lastSeenAt: NOW - 30, authenticatedAt: NOW - ABSOLUTE_SECONDS }],
    // The token's expiry is the absolute limit too: the session can last no longer than the token.
    ["absolute-limit", { lastSeenAt: NOW - 30, expiresAt: NOW }]
  ])("should log one %s timeout from the middleware, before any route matched, and nothing personal", async (reason, times) => {
    const { req, res, next } = identifiable(context(identifiableCitizen(times)));

    await sessionLifetime()(req, res, next);

    expect(securityEvents()).toEqual([{ securityEvent: "session-timeout", reason, route: "unrouted" }]);
    expectNothingPersonal(PERSONAL);
  });

  it("should log a slow payer's return as its own timeout reason", async () => {
    const session = {
      ...identifiableCitizen({ lastSeenAt: NOW - IDLE_SECONDS }),
      deedPollJourney: { answers: {}, visited: [], applicationId: "draft-77", paymentHandedOver: { applicationId: "draft-77", at: NOW - IDLE_SECONDS } }
    };
    const { req, res, next } = identifiable(context(session, "/payment-return/draft-77"));
    (req as unknown as { originalUrl: string }).originalUrl = "/payment-return/draft-77";

    await sessionLifetime()(req, res, next);

    expect(securityEvents()).toEqual([{ securityEvent: "session-timeout", reason: "slow-payer-return", route: "unrouted" }]);
    expectNothingPersonal(PERSONAL);
  });

  it("should log the caller's reason and route when a page ends a session IDAM refused", async () => {
    const { req, res } = identifiable(context(identifiableCitizen({ lastSeenAt: NOW - 30 })));
    (req as unknown as { route: { path: string } }).route = { path: "/check-answers" };

    await endAndLandOnTimedOut(req, res, "token-refused");

    expect(securityEvents()).toEqual([{ securityEvent: "session-timeout", reason: "token-refused", route: "/check-answers" }]);
    expectNothingPersonal(PERSONAL);
  });

  it("should log nothing for a session still inside its limits", async () => {
    const { req, res, next } = context(identifiableCitizen({ lastSeenAt: NOW - 30 }));

    await sessionLifetime()(req, res, next);

    expect(console.info).not.toHaveBeenCalled();
  });

  function identifiableCitizen(times: { authenticatedAt?: number; lastSeenAt: number; expiresAt?: number }): Record<string, unknown> {
    const signedIn = citizen(times) as { citizenSignIn: { citizen: Record<string, unknown> } };
    return { citizenSignIn: { citizen: { ...signedIn.citizenSignIn.citizen, uid: "uid-77", accessToken: "access-token-77", idToken: "id-token-77" } } };
  }

  function identifiable<T extends { req: Request }>(built: T): T {
    Object.assign(built.req, { ip: "203.0.113.9", sessionID: "sess-77" });
    return built;
  }

  function securityEvents(): unknown[] {
    return vi.mocked(console.info).mock.calls.map(([line]) => JSON.parse(String(line)));
  }

  function expectNothingPersonal(values: string[]): void {
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    for (const value of values) expect(logged).not.toContain(value);
  }
});

describe("sessionStoreTtl", () => {
  it("should keep a visitor part-way through signing in for two hours, for an activation email", () => {
    expect(sessionStoreTtl({ citizenSignIn: { flow: { state: "s" } } } as unknown as SessionData)).toBe(2 * 60 * 60);
  });

  it("should keep an anonymous record for the idle limit only", () => {
    expect(sessionStoreTtl({} as SessionData)).toBe(IDLE_SECONDS);
  });

  it("should keep a signed-in record past the idle limit, until just after the session's absolute end", () => {
    const ttl = sessionStoreTtl(citizen({ authenticatedAt: NOW, expiresAt: NOW + 3600 }) as unknown as SessionData);

    expect(ttl).toBeGreaterThan(IDLE_SECONDS);
    expect(ttl).toBe(3600 + 300);
  });
});

function citizen(times: { authenticatedAt?: number; lastSeenAt: number; expiresAt?: number }): Record<string, unknown> {
  return {
    citizenSignIn: {
      citizen: {
        uid: "u",
        accessToken: "a",
        idToken: "i",
        authenticatedAt: times.authenticatedAt ?? NOW - 600,
        lastSeenAt: times.lastSeenAt,
        expiresAt: times.expiresAt ?? NOW + 7200
      }
    }
  };
}

/** A signed-in session whose journey has `applicationId` open, sent to GOV.UK Pay at `handedOverAt` unless undefined. */
function payingFor(
  applicationId: string,
  handedOverAt: number | undefined,
  lastSeenAt = NOW - IDLE_SECONDS,
  journey: Record<string, unknown> = {}
): Record<string, unknown> {
  const paymentHandedOver = handedOverAt === undefined ? undefined : { applicationId, at: handedOverAt };
  return { ...citizen({ lastSeenAt }), deedPollJourney: { answers: {}, visited: [], applicationId, paymentHandedOver, ...journey } };
}

function lastSeen(req: Request): number {
  return (req.session as unknown as { citizenSignIn: { citizen: { lastSeenAt: number } } }).citizenSignIn.citizen.lastSeenAt;
}

function context(session: Record<string, unknown>, path = "/journeytype", method = "GET", headers: Record<string, string> = { "sec-fetch-mode": "navigate" }) {
  const res = { redirect: vi.fn(), sendStatus: vi.fn() };
  const req = { path, method, session, get: (name: string) => headers[name.toLowerCase()] };
  return { req: req as unknown as Request, res: res as unknown as Response & typeof res, next: vi.fn() as NextFunction };
}
