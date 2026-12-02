import type { NextFunction, Request, Response } from "express";
import type { SessionData } from "express-session";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { endSession } from "./citizen-session.js";
import { endSessionUrl } from "./idam.js";
import { ABSOLUTE_SECONDS, IDLE_SECONDS, sessionLifetime, sessionStoreTtl } from "./session-lifetime.js";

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

  it("should pass a visitor who is not signed in straight through", async () => {
    const { req, res, next } = context({});

    await sessionLifetime()(req, res, next);

    expect(next).toHaveBeenCalled();
  });
});

describe("sessionStoreTtl", () => {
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

function lastSeen(req: Request): number {
  return (req.session as unknown as { citizenSignIn: { citizen: { lastSeenAt: number } } }).citizenSignIn.citizen.lastSeenAt;
}

function context(session: Record<string, unknown>, path = "/journeytype") {
  const res = { redirect: vi.fn() };
  return { req: { path, session } as unknown as Request, res: res as unknown as Response & typeof res, next: vi.fn() as NextFunction };
}
