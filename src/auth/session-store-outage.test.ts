/**
 * What a request meets when Redis refuses the session read (OWASP plan D5, decision 3): the error page, never a pass
 * as if signed in or as if signed out. With the offline queue disabled this is what an outage looks like at once.
 */
import { createHmac } from "node:crypto";
import { errorHandler } from "@hmcts-cft/express-govuk-starter";
import express, { type Express } from "express";
import session from "express-session";
import request from "supertest";
import { describe, expect, it, vi } from "vitest";
import { sessionSettings } from "../security/session.js";
import { GuardedSessionStore } from "./guarded-session-store.js";
import { requireCitizen } from "./require-citizen.js";

const SECRET = "a-test-secret-that-is-long-enough-to-use";
const SESSION_ID = "outage-session";

describe("a session store outage", () => {
  it("should render the error page rather than reach a gated page", async () => {
    // Arrange
    const reached = vi.fn();
    const app = appWithRefusingStore(reached);

    // Act
    const response = await request(app).get("/check-your-answers").set("Cookie", sessionCookie());

    // Assert
    expect(response.status).toBe(500);
    expect(response.text).toBe("errors/500");
    expect(reached).not.toHaveBeenCalled();
  });

  it("should render the error page rather than send the caller to sign in", async () => {
    // Arrange
    const app = appWithRefusingStore(vi.fn());

    // Act
    const response = await request(app).get("/check-your-answers").set("Cookie", sessionCookie());

    // Assert
    expect(response.headers.location).toBeUndefined();
    expect(response.status).toBe(500);
  });
});

function appWithRefusingStore(reached: () => void): Express {
  const client = { eval: () => Promise.reject(new Error("The client is closed")) };
  const app = express();
  app.use((_req, res, next) => {
    res.render = (view: string) => {
      res.send(view);
    };
    next();
  });
  app.use(session({ ...sessionSettings(SECRET, false), store: new GuardedSessionStore({ client, prefix: "test:", ttl: () => 60 }) }));
  app.use(requireCitizen());
  app.get("/check-your-answers", (_req, res) => {
    reached();
    res.send("signed in");
  });
  app.use(errorHandler({ error: () => {}, log: () => {}, warn: () => {} }));
  return app;
}

// `express-session` reads only a cookie signed as `cookie-signature` signs it.
function sessionCookie(): string {
  const signature = createHmac("sha256", SECRET).update(SESSION_ID).digest("base64").replace(/=+$/, "");
  return `${sessionSettings(SECRET, false).name}=${encodeURIComponent(`s:${SESSION_ID}.${signature}`)}`;
}
