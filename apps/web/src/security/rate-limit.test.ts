/**
 * Driven over real HTTP, because what is being tested is how many requests get through — and the count
 * lives inside the library, keyed on the address the request arrived from.
 *
 * The limit is lowered to two for the test rather than firing 301 requests at it. `POST_LIMIT` itself is
 * asserted separately, so the number that ships is still pinned by a test.
 *
 * A SERVER PER TEST, each with its own limiter. One shared limiter made every test after the first read
 * a budget the earlier tests had already spent: the headers test looked like it was inspecting an
 * accepted POST and was in fact inspecting a 429, and reordering the file would have changed which
 * assertions held.
 */
import type { AddressInfo } from "node:net";
import express from "express";
import { describe, expect, it } from "vitest";
import { POST_LIMIT, POST_WINDOW_MINUTES, rateLimitPosts } from "./rate-limit.js";

const TEST_LIMIT = 2;

describe("rateLimitPosts", () => {
  it("should allow posts up to the limit and then refuse, with a page rather than a bare 429", async () => {
    await withServer(async (send) => {
      expect((await send("POST")).status).toBe(200);
      expect((await send("POST")).status).toBe(200);

      const refused = await send("POST");

      expect(refused.status).toBe(429);
      expect(refused.payload).toMatchObject({ view: "too-many-requests", title: "You have tried to do this too many times" });
    });
  });

  it("should not limit reading a page, however many times someone re-reads the question", async () => {
    await withServer(async (send) => {
      for (let attempt = 0; attempt < TEST_LIMIT + 3; attempt += 1) {
        expect((await send("GET")).status).toBe(200);
      }
    });
  });

  it("should tell a well-behaved client its limit through the standard headers", async () => {
    await withServer(async (send) => {
      const posted = await send("POST");

      // Explicitly an ACCEPTED post: these are the headers a client within its budget is told, and a
      // test that happened to be reading a refusal would assert the same thing for the wrong reason.
      expect(posted.status).toBe(200);
      expect(posted.headers.get("ratelimit-policy")).toContain(String(TEST_LIMIT));
      // The superseded `X-RateLimit-*` spelling is off: two sets of headers saying the same thing is one
      // more thing to keep in step.
      expect(posted.headers.get("x-ratelimit-limit")).toBeNull();

      // Nothing on a GET, because a GET is not counted — a header saying "1 of 300 used" on a page load
      // would describe a budget that reading pages does not draw on.
      expect((await send("GET")).headers.get("ratelimit-policy")).toBeNull();
    });
  });

  it("should ship a limit sized for real applicants rather than the library default of five", () => {
    // Roughly ten complete applications from one address per window — a solicitor's office or an advice
    // centre filing several deed polls in a sitting must never be refused.
    expect(POST_LIMIT).toBe(300);
    expect(POST_WINDOW_MINUTES).toBe(15);
  });
});

/** Run `body` against a server with a limiter of its own, and close it however the body ends. */
async function withServer(body: (send: Send) => Promise<void>): Promise<void> {
  const app = express();

  // Stands in for the view layer: the handler renders a template, and this reports which one with the
  // status already set on the response.
  app.use((_req, res, next) => {
    res.render = ((view: string, model: Record<string, unknown>) => res.json({ view, ...model })) as typeof res.render;
    next();
  });
  app.use(rateLimitPosts(TEST_LIMIT));
  app.get("/", (_req, res) => void res.json({ allowed: true }));
  app.post("/", (_req, res) => void res.json({ allowed: true }));

  const server = app.listen(0);
  await new Promise((resolve) => server.once("listening", resolve));
  const baseUrl = `http://localhost:${(server.address() as AddressInfo).port}`;

  try {
    await body(async (method) => {
      const response = await fetch(baseUrl, { method });
      return { status: response.status, headers: response.headers, payload: await response.json() };
    });
  } finally {
    await new Promise((resolve) => server.close(() => resolve(undefined)));
  }
}

type Send = (method: string) => Promise<{ status: number; headers: Headers; payload: unknown }>;
