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
import { afterEach, describe, expect, it, vi } from "vitest";
import { GET_LIMIT, POST_LIMIT, POST_WINDOW_MINUTES, rateLimitPageViews, rateLimitPosts } from "./rate-limit.js";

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

  it("should not count reading a page against the post budget", async () => {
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

describe("rateLimitPageViews", () => {
  it("should cap page views, because each one can cost a session record", async () => {
    // `csrf.ts` mints a token on the first sight of every session including a GET, so an unthrottled page
    // view is an unauthenticated request that writes a `sess:*` key with a 24-minute TTL. Nothing bounded
    // how many were live, and a full Redis makes express-session answer every applicant with a 500.
    await withServer(async (send) => {
      expect((await send("GET")).status).toBe(200);
      expect((await send("GET")).status).toBe(200);

      const refused = await send("GET");

      expect(refused.status).toBe(429);
      expect(refused.payload).toMatchObject({ view: "too-many-requests" });
    }, rateLimitPageViews(TEST_LIMIT));
  });

  it("should not count a post against the page-view budget, which the post limit already covers", async () => {
    await withServer(async (send) => {
      for (let attempt = 0; attempt < TEST_LIMIT + 3; attempt += 1) {
        expect((await send("POST")).status).toBe(200);
      }
    }, rateLimitPageViews(TEST_LIMIT));
  });

  it("should ship a ceiling far above anything a human does, since it is not a behavioural limit", () => {
    // Roughly eighty walks through a 25-page journey from one address per window: an advice centre behind
    // one NAT is never refused, and one address still cannot leave unbounded records in the store.
    expect(GET_LIMIT).toBe(2000);
  });
});

describe("rate-limited events", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["posts", "POST", rateLimitPosts],
    ["page-views", "GET", rateLimitPageViews]
  ] as const)("should log one %s refusal, naming no address", async (reason, method, limit) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    await withServer(async (send) => {
      for (let attempt = 0; attempt <= TEST_LIMIT; attempt += 1) await send(method);
    }, limit(TEST_LIMIT));

    expect(info.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([{ securityEvent: "rate-limited", reason, route: "unrouted" }]);
    const logged = JSON.stringify(info.mock.calls);
    for (const address of ["127.0.0.1", "::1", "localhost"]) expect(logged).not.toContain(address);
  });
});

/** Run `body` against a server with a limiter of its own, and close it however the body ends. */
async function withServer(body: (send: Send) => Promise<void>, limiter = rateLimitPosts(TEST_LIMIT)): Promise<void> {
  const app = express();

  // Stands in for the view layer: the handler renders a template, and this reports which one with the
  // status already set on the response.
  app.use((_req, res, next) => {
    res.render = ((view: string, model: Record<string, unknown>) => res.json({ view, ...model })) as typeof res.render;
    next();
  });
  app.use(limiter);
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
