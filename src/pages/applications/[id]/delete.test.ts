import path from "node:path";
import { fileURLToPath } from "node:url";
import { type ApplicationSummary, deleteDraft, listApplications } from "@hmcts/deed-poll-api-client";
import express, { type Express, type Request, type Response } from "express";
import nunjucks from "nunjucks";
import request from "supertest";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { respondToDraftFailure } from "../../../journey/draft-failure.js";
import { csrfProtection } from "../../../security/csrf.js";
import { GET, POST } from "./delete.js";

vi.mock("@hmcts/deed-poll-api-client");
vi.mock("../../../journey/draft-failure.js", () => ({ respondToDraftFailure: vi.fn() }));

const HERE = path.dirname(fileURLToPath(import.meta.url));

const GOVUK_FRONTEND = path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", "..");

const env = nunjucks.configure(
  [
    GOVUK_FRONTEND,
    path.join(HERE, "../.."),
    path.join(HERE, "../../(components)"),
    path.join(HERE, "../../../../libs/express-govuk-starter/src/govuk-frontend/views")
  ],
  { autoescape: true }
);

describe("GET /applications/{id}/delete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should ask the citizen to confirm, naming the application, with a CSRF-protected delete and a way back", async () => {
    listed([summary({ id: "0b6f5c1e-0000-4000-8000-000000000001", title: "Ada Lovelace" })]);
    const { req, res, render } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await GET(req, res, vi.fn());

    expect(listApplications).toHaveBeenCalledWith("tok", expect.anything());
    const page = html(render);
    expect(page).toMatch(/<h1[^>]*>\s*Are you sure you want to delete this application\?\s*</);
    expect(page).toContain("Ada Lovelace");
    expect(page).toMatch(/<form[^>]*method="post"[^>]*action="\/applications\/0b6f5c1e-0000-4000-8000-000000000001\/delete"/);
    expect(page).toContain('name="_csrf" value="a-token"');
    expect(page).toContain("Yes, delete it");
    expect(page).toMatch(/<a class="govuk-link" href="\/applications">Cancel<\/a>/);
  });

  it("should call an application with no new name yet a New application", async () => {
    listed([summary({ title: null })]);
    const { req, res, render } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("applications/[id]/delete", expect.objectContaining({ applicationTitle: "New application" }));
  });

  it("should send the citizen back to their applications for one the api does not let them delete", async () => {
    listed([summary({ isDeletable: false, isPaid: true })]);
    const { req, res, render, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/applications");
    expect(render).not.toHaveBeenCalled();
  });

  it("should send the citizen back to their applications for one that is not in their list", async () => {
    listed([summary({ id: "0b6f5c1e-0000-4000-8000-000000000002" })]);
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/applications");
  });

  it("should show the problem page when the api cannot be reached", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "slow" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await GET(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("unavailable", req, res);
    expect(logged).toHaveBeenCalledWith("Could not read the application to delete: timeout");
    logged.mockRestore();
  });

  it("should end the session when the api says the sign-in is over", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "unauthorized", message: "401" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await GET(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("session-over", req, res);
    logged.mockRestore();
  });

  it("should send a signed-out visitor to sign in without asking the api", async () => {
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001", undefined, false);

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/login?returnTo=%2Fapplications");
    expect(listApplications).not.toHaveBeenCalled();
  });

  it("should send the citizen back to their applications, without asking the api, for an id that cannot be a draft's", async () => {
    const { req, res, redirect, render } = context("Synthetic-Applicant-Name");

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/applications");
    expect(listApplications).not.toHaveBeenCalled();
    expect(render).not.toHaveBeenCalled();
  });
});

describe("POST /applications/{id}/delete", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should delete the draft and return to the applications with the deleted banner", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(deleteDraft).toHaveBeenCalledWith("0b6f5c1e-0000-4000-8000-000000000001", "tok", expect.anything());
    expect(redirect).toHaveBeenCalledWith(303, "/applications?deleted=1");
  });

  it("should delete nothing, without asking the api, for an id that cannot be a draft's", async () => {
    const { req, res, redirect } = context("Synthetic-Applicant-Name");

    await POST(req, res, vi.fn());

    expect(deleteDraft).not.toHaveBeenCalled();
    expect(redirect).toHaveBeenCalledWith(303, "/applications");
  });

  it("should treat a draft that is already gone as deleted", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "404" } });
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/applications?deleted=1");
  });

  it("should return to the applications with the error summary when the draft holds a payment", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "conflict", code: "HOLDS_PAYMENT", status: 409, message: "409" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, session } = context("0b6f5c1e-0000-4000-8000-000000000001", {
      answers: {},
      visited: [],
      applicationId: "0b6f5c1e-0000-4000-8000-000000000001"
    });

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/applications?notDeleted=holds-payment");
    expect(session.deedPollJourney).toEqual({ answers: {}, visited: [], applicationId: "0b6f5c1e-0000-4000-8000-000000000001" });
    logged.mockRestore();
  });

  it("should clear the journey when the deleted draft is the one open on the session", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });
    const { req, res, session, save } = context("0b6f5c1e-0000-4000-8000-000000000001", {
      answers: {},
      visited: [],
      applicationId: "0b6f5c1e-0000-4000-8000-000000000001"
    });

    await POST(req, res, vi.fn());

    expect(session.deedPollJourney).toBeUndefined();
    expect(save).toHaveBeenCalled();
  });

  it("should show the problem page for a conflict that is not a held payment", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "conflict", code: "STALE_REVISION", status: 409, message: "409" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("unavailable", req, res);
    expect(redirect).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("should still return to the applications, logging it, when the session cannot be saved after the delete", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect, save } = context("0b6f5c1e-0000-4000-8000-000000000001", {
      answers: {},
      visited: [],
      applicationId: "0b6f5c1e-0000-4000-8000-000000000001"
    });
    save.mockImplementation((callback: (error?: Error) => void) => callback(new Error("redis is down")));

    await POST(req, res, vi.fn());

    expect(logged).toHaveBeenCalledWith("Could not save the session after deleting the open draft");
    expect(redirect).toHaveBeenCalledWith(303, "/applications?deleted=1");
    logged.mockRestore();
  });

  it("should keep the journey of another draft that is open", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });
    const { req, res, session } = context("0b6f5c1e-0000-4000-8000-000000000001", {
      answers: {},
      visited: [],
      applicationId: "0b6f5c1e-0000-4000-8000-000000000002"
    });

    await POST(req, res, vi.fn());

    expect(session.deedPollJourney).toEqual({ answers: {}, visited: [], applicationId: "0b6f5c1e-0000-4000-8000-000000000002" });
  });

  it("should show the problem page, and log only the error kind, when the api cannot be reached", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "connect ECONNREFUSED" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, redirect } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("unavailable", req, res);
    expect(redirect).not.toHaveBeenCalled();
    expect(logged).toHaveBeenCalledWith("Could not delete a draft from the dashboard: unavailable");
    logged.mockRestore();
  });

  it("should end the session when the api says the sign-in is over", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: false, error: { kind: "unauthorized", message: "401" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res } = context("0b6f5c1e-0000-4000-8000-000000000001");

    await POST(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("session-over", req, res);
    logged.mockRestore();
  });

  it("should refuse a post without the CSRF token, and delete nothing", async () => {
    const response = await request(csrfApp()).post("/applications/0b6f5c1e-0000-4000-8000-000000000001/delete").type("form").send({});

    expect(response.status).toBe(403);
    expect(deleteDraft).not.toHaveBeenCalled();
  });

  it("should accept a post carrying the session's CSRF token", async () => {
    vi.mocked(deleteDraft).mockResolvedValue({ ok: true, data: undefined });

    const response = await request(csrfApp("a-token"))
      .post("/applications/0b6f5c1e-0000-4000-8000-000000000001/delete")
      .type("form")
      .send({ _csrf: "a-token" });

    expect(response.status).toBe(303);
    expect(response.headers.location).toBe("/applications?deleted=1");
  });
});

function listed(applications: ApplicationSummary[]): void {
  vi.mocked(listApplications).mockResolvedValue({ ok: true, data: applications });
}

function summary(overrides: Partial<ApplicationSummary> = {}): ApplicationSummary {
  return {
    id: "0b6f5c1e-0000-4000-8000-000000000001",
    kind: "adult",
    title: "Ada Lovelace",
    status: "IN_PROGRESS",
    action: "CONTINUE",
    startedAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-02T10:00:00Z",
    expiresAt: "2027-06-01T10:00:00Z",
    submittedAt: null,
    reference: null,
    isDeletable: true,
    isPaid: false,
    nextStep: null,
    ...overrides
  };
}

function context(id: string, journey?: Record<string, unknown>, isSignedIn = true) {
  const render = vi.fn();
  const redirect = vi.fn();
  const save = vi.fn((callback: (error?: Error) => void) => callback());
  const session: Record<string, unknown> = { save, ...(journey ? { deedPollJourney: journey } : {}) };
  if (isSignedIn) session.citizenSignIn = { citizen: { uid: "u", accessToken: "tok" } };
  const req = { session, params: { id } } as unknown as Request;
  const res = { render, redirect, locals: {} } as unknown as Response;
  return { req, res, render, redirect, session, save };
}

/** The page as the browser gets it: the handler's own view model through the real template. */
function html(render: ReturnType<typeof vi.fn>): string {
  const [view, model] = render.mock.calls[0] as [string, Record<string, unknown>];
  return env.render(`${view}.njk`, { csrfToken: "a-token", ...model });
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
  server.post("/applications/:id/delete", POST);
  return server;
}
