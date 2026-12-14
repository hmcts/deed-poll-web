import { configureHelmet, configureNonce } from "@hmcts-cft/express-govuk-starter";
import express from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { isGoogleTagManagerOn } from "./google-tag-manager.js";

describe("isGoogleTagManagerOn", () => {
  it("should be off when GTM is disabled, even with a container id", () => {
    expect(isGoogleTagManagerOn({ enabled: false, containerId: "GTM-ABC123" })).toBe(false);
  });

  it("should be off when GTM is enabled but no container id is set, as in a deployed environment today", () => {
    expect(isGoogleTagManagerOn({ enabled: true, containerId: "" })).toBe(false);
    expect(isGoogleTagManagerOn({ enabled: true })).toBe(false);
  });

  it("should be on only when GTM is enabled and a container id is set", () => {
    expect(isGoogleTagManagerOn({ enabled: true, containerId: "GTM-ABC123" })).toBe(true);
  });

  it("should treat any non-empty container id as on, as the snippets do, so the CSP never blocks a loader they inject", () => {
    expect(isGoogleTagManagerOn({ enabled: true, containerId: "  " })).toBe(true);
  });
});

describe("the CSP built from the GTM settings", () => {
  it("should name no Google origin when GTM is disabled", async () => {
    const policy = await contentSecurityPolicy({ enabled: false, containerId: "GTM-ABC123" });

    expect(policy).not.toMatch(/googletagmanager|google-analytics/);
  });

  it("should name no Google origin when GTM is enabled without a container id", async () => {
    const policy = await contentSecurityPolicy({ enabled: true, containerId: "" });

    expect(policy).not.toMatch(/googletagmanager|google-analytics/);
  });

  it("should allow Google's origins as before when GTM is enabled with a container id", async () => {
    const policy = await contentSecurityPolicy({ enabled: true, containerId: "GTM-ABC123" });

    expect(policy).toContain("script-src 'self' 'nonce-");
    expect(policy).toMatch(/script-src[^;]*https:\/\/\*\.googletagmanager\.com/);
    expect(policy).toMatch(/connect-src[^;]*https:\/\/\*\.google-analytics\.com/);
    expect(policy).toMatch(/img-src[^;]*https:\/\/\*\.google-analytics\.com/);
    expect(policy).toMatch(/frame-src[^;]*https:\/\/\*\.googletagmanager\.com/);
  });
});

async function contentSecurityPolicy(gtm: { enabled: boolean; containerId: string }): Promise<string> {
  const app = express();
  app.use(configureNonce());
  app.use(configureHelmet({ enableGoogleTagManager: isGoogleTagManagerOn(gtm), isDevelopment: false }));
  app.get("/", (_req, res) => {
    res.send("ok");
  });

  const response = await request(app).get("/");

  return response.headers["content-security-policy"] ?? "";
}
