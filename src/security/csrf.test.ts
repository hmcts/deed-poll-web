import type { Request, Response } from "express";
import type { Session } from "express-session";
import { afterEach, describe, expect, it, vi } from "vitest";
import { CSRF_FIELD, csrfProtection } from "./csrf.js";

describe("csrfProtection", () => {
  it("should put a token on the page, so the form it renders can submit one", () => {
    const { req, res, next } = request("GET");

    csrfProtection()(req, res, next);

    expect(res.locals.csrfToken).toMatch(/^[\w-]{20,}$/);
    expect(next).toHaveBeenCalled();
  });

  it("should keep one token for the life of the session, so a page left open still submits", () => {
    const session = {} as Session;
    const first = request("GET", { session });
    const second = request("GET", { session });

    csrfProtection()(first.req, first.res, first.next);
    csrfProtection()(second.req, second.res, second.next);

    expect(second.res.locals.csrfToken).toBe(first.res.locals.csrfToken);
  });

  it("should give different sessions different tokens", () => {
    const first = request("GET");
    const second = request("GET");

    csrfProtection()(first.req, first.res, first.next);
    csrfProtection()(second.req, second.res, second.next);

    expect(second.res.locals.csrfToken).not.toBe(first.res.locals.csrfToken);
  });

  it("should accept a POST carrying this session's token", () => {
    const session = {} as Session;
    const issued = tokenFor(session);
    const { req, res, next } = request("POST", { session, body: { [CSRF_FIELD]: issued } });

    csrfProtection()(req, res, next);

    expect(next).toHaveBeenCalled();
    expect(res.render).not.toHaveBeenCalled();
  });

  it("should accept a token sent as a header, for a request with no form behind it", () => {
    const session = {} as Session;
    const issued = tokenFor(session);
    const { req, res, next } = request("POST", { session, headers: { "x-csrf-token": issued } });

    csrfProtection()(req, res, next);

    expect(next).toHaveBeenCalled();
  });

  it("should refuse a POST with no token at all, which is what a form on another site sends", () => {
    const { req, res, next } = request("POST", { body: { "answers[journeytype_radios_1]": "Adult" } });

    csrfProtection()(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
    // `startAgainPath`, not the first page: that page is closed to a browser still holding a filed
    // application, so a link there would strand the one visitor who most needs to start over.
    expect(res.render).toHaveBeenCalledWith("session-expired", expect.objectContaining({ title: "The page has expired", startAgainPath: "/start-again" }));
  });

  it("should refuse a token of the right shape but the wrong value", () => {
    const session = {} as Session;
    const issued = tokenFor(session);
    // Same length as the real one: a comparison that only checked length, or that compared prefixes,
    // would let this through.
    const forged = `${"a".repeat(issued.length - 1)}b`;
    const { req, res, next } = request("POST", { session, body: { [CSRF_FIELD]: forged } });

    csrfProtection()(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("should refuse a non-ASCII token of the right character count rather than throwing", () => {
    const session = {} as Session;
    const issued = tokenFor(session);
    // One multibyte character, so the STRING length matches the issued token while the UTF-8 byte
    // length does not. A length check on the strings passed this to `timingSafeEqual`, which throws on
    // unequal buffers — a 500 error page, from any client that asked for one.
    const forged = `${"a".repeat(issued.length - 1)}é`;
    const { req, res, next } = request("POST", { session, body: { [CSRF_FIELD]: forged } });

    csrfProtection()(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("should refuse a token posted twice, which arrives as an array rather than a string", () => {
    const session = {} as Session;
    const issued = tokenFor(session);
    const { req, res, next } = request("POST", { session, body: { [CSRF_FIELD]: [issued, "anything"] } });

    csrfProtection()(req, res, next);

    expect(next).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(403);
  });

  it("should refuse every method that changes something, not only POST", () => {
    for (const method of ["POST", "PUT", "PATCH", "DELETE"]) {
      const { req, res, next } = request(method);

      csrfProtection()(req, res, next);

      expect(next, method).not.toHaveBeenCalled();
    }
  });

  it("should explain the refusal in Welsh to a Welsh applicant", () => {
    const { req, res, next } = request("POST", { locals: { locale: "cy" } });

    csrfProtection()(req, res, next);

    expect(res.render).toHaveBeenCalledWith("session-expired", expect.objectContaining({ title: "Mae'r dudalen wedi dod i ben" }));
  });
});

/** The token this session would be issued — read by running the middleware over a GET. */
function tokenFor(session: Session): string {
  const { req, res, next } = request("GET", { session });
  csrfProtection()(req, res, next);
  return res.locals.csrfToken as string;
}

describe("csrf-refused events", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it.each([
    ["missing-token", {}],
    ["wrong-token", { [CSRF_FIELD]: "forged-token-1" }]
  ])("should log one %s refusal, carrying neither token nor anything identifying", (reason, body) => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const session = { id: "sess-1" } as unknown as Session;
    const issued = tokenFor(session);
    const { req, res, next } = request("POST", { session, body });
    Object.assign(req, { ip: "203.0.113.9", sessionID: "sess-1" });

    csrfProtection()(req, res, next);

    expect(info.mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([{ securityEvent: "csrf-refused", reason, route: "unrouted" }]);
    const logged = JSON.stringify(info.mock.calls);
    for (const value of [issued, "forged-token-1", "sess-1", "203.0.113.9"]) expect(logged).not.toContain(value);
  });

  it("should log nothing for a POST carrying this session's token", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});
    const session = {} as Session;
    const { req, res, next } = request("POST", { session, body: { [CSRF_FIELD]: tokenFor(session) } });

    csrfProtection()(req, res, next);

    expect(info).not.toHaveBeenCalled();
  });
});

function request(
  method: string,
  {
    session = {} as Session,
    body = {},
    headers = {},
    locals = {}
  }: { session?: Session; body?: unknown; headers?: Record<string, string>; locals?: Record<string, unknown> } = {}
) {
  const req = {
    method,
    session,
    body,
    get: (name: string) => headers[name.toLowerCase()]
  } as unknown as Request;

  const res = {
    locals,
    render: vi.fn(),
    status: vi.fn().mockReturnThis()
  } as unknown as Response;

  return { req, res, next: vi.fn() };
}
