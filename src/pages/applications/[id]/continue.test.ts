import { getDraft } from "@hmcts/deed-poll-api-client";
import express, { type Express, type Request, type Response } from "express";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { respondToDraftFailure } from "../../../journey/draft-failure.js";
import { csrfProtection } from "../../../security/csrf.js";
import { POST } from "./continue.js";

vi.mock("@hmcts/deed-poll-api-client");
vi.mock("../../../journey/draft-failure.js", () => ({ respondToDraftFailure: vi.fn() }));

describe("POST /applications/{id}/continue", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should open the draft on the session and land on its next unanswered page", async () => {
    draftFound({ journeytype_radios_1: "Adult" }, ["/journeytype"]);
    const { req, res, redirect, session, save } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(getDraft).toHaveBeenCalledWith("0b6f5c1e-0000-4000-8000-000000000001", "tok", expect.anything());
    expect(session.deedPollJourney).toMatchObject({ applicationId: "0b6f5c1e-0000-4000-8000-000000000001" });
    expect(save).toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith(303, "/ajyourself");
  });

  it("should start the journey at its first page for a draft with nothing answered", async () => {
    draftFound({}, []);
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/journeytype");
  });

  it("should replace another draft's journey, so its held files and payment do not follow", async () => {
    draftFound({}, []);
    const { req, res, session } = context("0b6f5c1e-0000-4000-8000-000000000001", {
      answers: {},
      visited: ["/journeytype"],
      applicationId: "0b6f5c1e-0000-4000-8000-000000000002",
      uploads: { f: [] }
    });

    await POST(req, res, vi.fn());

    expect(session.deedPollJourney).toMatchObject({ applicationId: "0b6f5c1e-0000-4000-8000-000000000001", visited: [] });
    expect(session.deedPollJourney).not.toHaveProperty("uploads");
  });

  it("should keep the journey of the draft that is already open", async () => {
    draftFound({}, []);
    const { req, res, session } = context("0b6f5c1e-0000-4000-8000-000000000001", {
      answers: {},
      visited: ["/journeytype"],
      applicationId: "0b6f5c1e-0000-4000-8000-000000000001",
      uploads: { f: [] }
    });

    await POST(req, res, vi.fn());

    expect(session.deedPollJourney).toMatchObject({ applicationId: "0b6f5c1e-0000-4000-8000-000000000001", uploads: { f: [] } });
  });

  it("should send the citizen back to their applications when the draft is not theirs or no longer exists", async () => {
    vi.mocked(getDraft).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "404" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, session } = context("0b6f5c1e-0000-4000-8000-000000000009");

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/applications");
    expect(session.deedPollJourney).toBeUndefined();
    logged.mockRestore();
  });

  it("should show the problem page, and log only the error kind, when the api cannot be reached", async () => {
    vi.mocked(getDraft).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "connect ECONNREFUSED" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("unavailable", req, res);
    expect(redirect).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledWith("Could not open a draft from the dashboard: unavailable");
    logged.mockRestore();
  });

  it("should end the session when the api says the sign-in is over", async () => {
    vi.mocked(getDraft).mockResolvedValue({ ok: false, error: { kind: "unauthorized", message: "401" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("session-over", req, res);
    logged.mockRestore();
  });

  it("should show the problem page rather than a page that cannot find the draft when the session cannot be saved", async () => {
    draftFound({}, []);
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001", undefined, new Error("redis is down"));

    await POST(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("unavailable", req, res);
    expect(redirect).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("should send a signed-out visitor to sign in without asking the api", async () => {
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001", undefined, undefined, false);

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/login?returnTo=%2Fapplications");
    expect(getDraft).not.toHaveBeenCalled();
  });

  it("should send the citizen back to their applications, without asking the api, for an id that cannot be a draft's", async () => {
    const { req, res, redirect, session } = context("Synthetic-Applicant-Name");

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/applications");
    expect(getDraft).not.toHaveBeenCalled();
    expect(session.deedPollJourney).toBeUndefined();
  });

  it("should refuse a post without the CSRF token, and open nothing", async () => {
    draftFound({}, []);

    const response = await request(csrfApp()).post("/applications/0b6f5c1e-0000-4000-8000-000000000001/continue").type("form").send({});

    expect(response.status).toBe(403);
    expect(getDraft).not.toHaveBeenCalled();
  });

  it("should accept a post carrying the session's CSRF token", async () => {
    draftFound({}, []);

    const response = await request(csrfApp("a-token"))
      .post("/applications/0b6f5c1e-0000-4000-8000-000000000001/continue")
      .type("form")
      .send({ _csrf: "a-token" });

    expect(response.status).toBe(303);
    expect(response.headers.location).toBe("/journeytype");
  });
});

function draftFound(answers: Record<string, string>, progress: string[]): void {
  vi.mocked(getDraft).mockResolvedValue({
    ok: true,
    data: {
      id: "0b6f5c1e-0000-4000-8000-000000000001",
      answers,
      progress,
      citizenship: null,
      revision: 1,
      createdAt: "2026-12-01T10:00:00Z",
      updatedAt: "2026-12-02T10:00:00Z",
      expiresAt: "2027-06-01T10:00:00Z"
    }
  });
}

function context(id: string, journey?: Record<string, unknown>, saveError?: Error, isSignedIn = true) {
  const redirect = vi.fn();
  const save = vi.fn((callback: (error?: Error) => void) => callback(saveError));
  const session: Record<string, unknown> = { save, ...(journey ? { deedPollJourney: journey } : {}) };
  if (isSignedIn) session.citizenSignIn = { citizen: { uid: "u", accessToken: "tok" } };
  const req = { session, params: { id } } as unknown as Request;
  const res = { redirect, locals: {} } as unknown as Response;
  return { req, res, redirect, session, save };
}

/** The route behind the real CSRF gate, with the session it reads a token from. */
function csrfApp(csrfToken?: string): Express {
  const server = express();
  server.use(express.urlencoded({ extended: false }));
  server.use((req, res, next) => {
    const session = { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } }, csrfToken, save: (callback: () => void) => callback() };
    (req as unknown as { session: unknown }).session = session;
    res.render = ((view: string) => res.send(view)) as Response["render"];
    next();
  });
  server.use(csrfProtection());
  server.post("/applications/:id/continue", POST);
  return server;
}
