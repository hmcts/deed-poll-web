import { readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { PAGES } from "@hmcts/deed-poll-journey";
import { configureCookieManager } from "@hmcts-cft/express-govuk-starter";
import express, { type Express } from "express";
import request from "supertest";
import { describe, expect, it } from "vitest";
import { isPublicPath, requireCitizen } from "./require-citizen.js";

const PAGES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../pages");

/** The pages a visitor reaches without signing in, by decision 3. Anything else added under `pages/` is gated. */
const EXPECTED_PUBLIC = [
  "/",
  "/accessibility-statement",
  "/contact-us",
  "/eligibility",
  "/eligibility/may-not-be-eligible",
  "/login",
  "/logout",
  "/oauth2/callback",
  "/privacy-policy",
  "/session-timed-out",
  "/signed-out",
  "/terms-and-conditions"
];

describe("requireCitizen", () => {
  it("should send a visitor without a session to sign in, remembering the page", async () => {
    const response = await request(app()).get("/journeytype?lng=cy");

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(`/login?returnTo=${encodeURIComponent("/journeytype?lng=cy")}`);
  });

  it("should send a signed-out visitor to sign in and back to Your applications", async () => {
    const response = await request(app()).get("/applications");

    expect(response.status).toBe(302);
    expect(response.headers.location).toBe(`/login?returnTo=${encodeURIComponent("/applications")}`);
  });

  it("should let a signed-in citizen through", async () => {
    const response = await request(app({ citizenSignIn: { citizen: { uid: "u" } } })).get("/journeytype");

    expect(response.status).toBe(200);
  });

  it("should not count a sign-in still in progress as signed in", async () => {
    const response = await request(app({ citizenSignIn: { flow: { state: "s" } } })).get("/journeytype");

    expect(response.status).toBe(302);
  });

  it("should send a form posted without a session to sign in with a GET, and not back to the form", async () => {
    const response = await request(app()).post("/journeytype").type("form").send({ a: "b" });

    expect(response.status).toBe(303);
    expect(response.headers.location).toBe("/login");
  });

  it.each(["/", "/login", "/oauth2/callback", "/cookies", "/privacy-policy", "/health/readiness", "/assets/css/index.css"])(
    "should leave %s public",
    async (publicPath) => {
      const response = await request(app()).get(publicPath);

      expect(response.status).toBe(200);
    }
  );

  it("should leave every route the starter's cookie manager registers public, so a visitor can accept or reject cookies", () => {
    const server = express();
    configureCookieManager(server, { categories: { essential: ["connect.sid"] } });

    const routes = (server.router.stack as { route?: { path: string } }[]).flatMap((layer) => (layer.route ? [layer.route.path] : []));

    expect(routes).toEqual(expect.arrayContaining(["/cookies", "/cookies/save-preferences"]));
    for (const route of routes) {
      expect(isPublicPath(route), `${route} is gated`).toBe(true);
    }
  });

  it("should not make a page public just because its name starts like a public one", () => {
    expect(isPublicPath("/healthcare")).toBe(false);
    expect(isPublicPath("/favicon-page")).toBe(false);
    expect(isPublicPath("/health")).toBe(true);
    expect(isPublicPath("/health/readiness")).toBe(true);
  });

  it("should not make Vite's development paths public in a deployed pod", () => {
    for (const devPath of ["/@vite/client", "/@fs/x", "/src/assets/js/index.ts", "/node_modules/.vite/deps/x.js"]) {
      expect(isPublicPath(devPath, true), devPath).toBe(false);
      expect(isPublicPath(devPath, false), devPath).toBe(true);
    }
  });

  it("should gate every page of the journey, payment included", () => {
    const gated = [
      ...PAGES.map((page) => page.path),
      "/check-answers",
      "/pay",
      "/payment-return",
      "/payment-return/app-1",
      "/payment-pending",
      "/payment-failed",
      "/payment-unavailable",
      "/payment-problem",
      "/application-not-sent",
      "/confirmation",
      "/start-again"
    ];

    for (const journeyPath of gated) {
      expect(isPublicPath(journeyPath), `${journeyPath} is public`).toBe(false);
    }
  });

  it("should make public exactly the pages decision 3 names, and gate every other page file", () => {
    // Read off the filesystem, so a page added later is in this list whether or not anyone remembers this test.
    const publicPages = pageRoutes().filter(isPublicPath).sort();

    expect(publicPages).toEqual(EXPECTED_PUBLIC);
  });
});

function app(session: Record<string, unknown> = {}): Express {
  const server = express();
  server.use((req, _res, next) => {
    (req as unknown as { session: Record<string, unknown> }).session = session;
    next();
  });
  server.use(requireCitizen());
  server.use((_req, res) => {
    res.status(200).send("reached");
  });
  return server;
}

/** Every route `simple-router` mounts from `src/pages`: `(group)` directories dropped, `index` is the directory. */
function pageRoutes(directory = PAGES_DIR, prefix = ""): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    if (entry.isDirectory()) {
      const segment = /^\(.*\)$/.test(entry.name) ? "" : `/${entry.name}`;
      return pageRoutes(path.join(directory, entry.name), prefix + segment);
    }
    if (!entry.name.endsWith(".ts") || entry.name.endsWith(".test.ts")) return [];
    const name = entry.name.replace(/\.ts$/, "");
    return [name === "index" ? prefix || "/" : `${prefix}/${name}`];
  });
}
