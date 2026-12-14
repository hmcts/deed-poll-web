import { describe, expect, it } from "vitest";
import { ABSOLUTE_TIMEOUT_HOURS, IDLE_TIMEOUT_MINUTES, sessionCookieName, sessionSettings } from "./session.js";

const SECRET = "a-real-secret-from-the-key-vault";

describe("sessionSettings", () => {
  it("should keep the session cookie away from script, and from cross-site POSTs", () => {
    const settings = sessionSettings(SECRET);

    expect(settings.cookie).toMatchObject({ httpOnly: true, sameSite: "lax", path: "/" });
  });

  it("should mark the cookie secure only where the service is served over HTTPS", () => {
    // A `secure` cookie is never returned over plain HTTP, so setting it locally would make every page a
    // new session — which looks like a broken service rather than a misconfigured one.
    expect(sessionSettings(SECRET, true).cookie?.secure).toBe(true);
    expect(sessionSettings(SECRET, false).cookie?.secure).toBe(false);
  });

  it("should keep the 24-minute idle limit the captured service has, and a cookie that lasts the absolute limit", () => {
    const settings = sessionSettings(SECRET);

    // The idle limit itself is enforced from the session's timestamps (`auth/session-lifetime.ts`). The cookie has to
    // outlive it, or a timed-out citizen's browser would send no cookie and their IDAM session could not be ended.
    expect(IDLE_TIMEOUT_MINUTES).toBe(24);
    expect(ABSOLUTE_TIMEOUT_HOURS).toBe(8);
    expect(settings.cookie?.maxAge).toBe(8 * 60 * 60 * 1000);
    // Rolling is what makes it an IDLE timeout: without it the 24 minutes run from the first page and an
    // applicant is thrown out mid-journey however busy they have been.
    expect(settings.rolling).toBe(true);
  });

  it("should name the cookie __Host- when deployed, so no sibling host can plant one, and plainly over local http", () => {
    expect(sessionSettings(SECRET, true).name).toBe("__Host-connect.sid");
    expect(sessionSettings(SECRET, false).name).toBe("connect.sid");
    // What `__Host-` requires of the cookie, or the browser drops it.
    expect(sessionSettings(SECRET, true).cookie).toMatchObject({ secure: true, path: "/" });
    expect(sessionSettings(SECRET, true).cookie).not.toHaveProperty("domain");
    expect(sessionCookieName(false)).toBe("connect.sid");
  });

  it("should not store a session for someone who has answered nothing", () => {
    const settings = sessionSettings(SECRET);

    expect(settings.saveUninitialized).toBe(false);
    expect(settings.resave).toBe(false);
  });

  it("should refuse to start a deployed service with a secret published in this repository", () => {
    expect(() => sessionSettings("session-secret", true)).toThrow(/SESSION_SECRET/);
    expect(() => sessionSettings("default-secret-change-in-production", true)).toThrow(/SESSION_SECRET/);
    expect(() => sessionSettings("", true)).toThrow(/SESSION_SECRET/);
  });

  it("should refuse to start a deployed service with a secret shorter than 32 characters, without echoing it", () => {
    const shortSecret = "x".repeat(31);

    const message = thrownMessage(() => sessionSettings(shortSecret, true));

    expect(message).toBe("SESSION_SECRET is too short: it must be at least 32 characters");
    expect(message).not.toContain(shortSecret);
  });

  it("should start a deployed service with a 32-character secret", () => {
    expect(() => sessionSettings("x".repeat(32), true)).not.toThrow();
  });

  it("should allow a short secret outside production, where nothing is at risk", () => {
    expect(() => sessionSettings("short", false)).not.toThrow();
  });

  it("should allow the placeholder secret outside production, where nothing is at risk", () => {
    expect(() => sessionSettings("session-secret", false)).not.toThrow();
  });

  it("should pass the given secret through, so the key vault value is what signs the cookie", () => {
    expect(sessionSettings(SECRET, true).secret).toBe(SECRET);
  });
});

function thrownMessage(action: () => unknown): string {
  try {
    action();
  } catch (error) {
    return (error as Error).message;
  }
  return "";
}
