import type { Request } from "express";
import type { Session } from "express-session";
import { describe, expect, it, vi } from "vitest";
import { regenerateSession } from "./regenerate-session.js";

describe("regenerateSession", () => {
  it("should replace the session id while keeping the application it holds", async () => {
    const { req, session } = context();

    await regenerateSession(req);

    expect(session.regenerate).toHaveBeenCalled();
    expect(req.session).toMatchObject({
      deedPollJourney: { answers: { ajnewname_text_1: "Alex" }, reference: "KBDP2026-104" },
      locale: "cy"
    });
  });

  it("should keep the applicant's language, so a Welsh journey does not finish in English", async () => {
    const { req } = context();

    await regenerateSession(req);

    expect((req.session as unknown as { locale?: string }).locale).toBe("cy");
  });

  it("should leave the new session its own cookie rather than restoring the old one's dates", async () => {
    const { req, session } = context();
    const oldCookie = session.cookie;

    await regenerateSession(req);

    expect(req.session.cookie).not.toBe(oldCookie);
  });

  it("should write the new session away before resolving, so the next request can read it", async () => {
    const order: string[] = [];
    const { req, session } = context();
    vi.mocked(session.save).mockImplementation(((callback: (error?: unknown) => void) => {
      order.push("saved");
      callback();
    }) as typeof session.save);

    await regenerateSession(req);
    order.push("resolved");

    expect(order).toEqual(["saved", "resolved"]);
  });

  it("should carry on with the old session id when regeneration fails, not fail a filed application", async () => {
    const logger = { error: vi.fn() };
    const { req, session } = context();
    vi.mocked(session.regenerate).mockImplementation(((callback: (error?: unknown) => void) => {
      callback(new Error("redis is gone"));
      return session;
    }) as typeof session.regenerate);

    await expect(regenerateSession(req, logger)).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalled();
    expect(session.save).not.toHaveBeenCalled();
  });

  it("should log a failed save rather than swallowing it, and still resolve", async () => {
    const logger = { error: vi.fn() };
    const { req, session } = context();
    vi.mocked(session.save).mockImplementation(((callback: (error?: unknown) => void) => {
      callback(new Error("redis is gone"));
      return session;
    }) as typeof session.save);

    await expect(regenerateSession(req, logger)).resolves.toBeUndefined();

    expect(logger.error).toHaveBeenCalled();
  });
});

/**
 * A request whose session behaves as express-session's does: `regenerate` empties the session and gives
 * it a fresh cookie, and the caller's data is gone unless something carries it across.
 */
function context() {
  const session = {
    cookie: { originalMaxAge: 1440000, path: "/" },
    locale: "cy",
    csrfToken: "a-token",
    deedPollJourney: { answers: { ajnewname_text_1: "Alex" }, reference: "KBDP2026-104" },
    regenerate: vi.fn((callback: (error?: unknown) => void) => {
      for (const key of Object.keys(session)) {
        if (typeof (session as Record<string, unknown>)[key] !== "function") delete (session as Record<string, unknown>)[key];
      }
      session.cookie = { originalMaxAge: 1440000, path: "/" };
      callback();
      return session;
    }),
    save: vi.fn((callback: (error?: unknown) => void) => {
      callback();
      return session;
    })
  } as unknown as Session & { cookie: { originalMaxAge: number; path: string } };

  return { req: { session } as Request, session };
}
