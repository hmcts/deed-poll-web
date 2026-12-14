import { type ApplicationSummary, listApplications, listDocuments } from "@hmcts/deed-poll-api-client";
import { getJourney } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signIn } from "../../auth/citizen-session.js";
import { completeLogin } from "../../auth/idam.js";
import { GET } from "./callback.js";

vi.mock("@hmcts/deed-poll-api-client");
// The real read of the newest draft's files, against the mocked adapter.
vi.unmock("../../journey/draft-session.js");

vi.mock("../../auth/idam.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../auth/idam.js")>()),
  completeLogin: vi.fn()
}));
vi.mock("../../auth/citizen-session.js", async (importOriginal) => ({
  ...(await importOriginal<typeof import("../../auth/citizen-session.js")>()),
  signIn: vi.fn()
}));

const FLOW = { codeVerifier: "v", state: "expected", returnTo: "/journeytype" };
const CITIZEN = { uid: "uid-1", roles: ["citizen"], accessToken: "a", idToken: "i", expiresAt: 2_000 };

describe("GET /oauth2/callback", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(completeLogin).mockResolvedValue(CITIZEN);
    // As the real one does, minus the new session id: the citizen is on the session the rest of the callback reads.
    vi.mocked(signIn).mockImplementation(async (req, citizen) => {
      Object.assign(req.session, { citizenSignIn: { citizen: { uid: citizen.uid, accessToken: citizen.accessToken } } });
    });
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [] });
    vi.mocked(listDocuments).mockResolvedValue({ ok: true, data: [] });
  });

  it("should sign the citizen in and send them where they were going", async () => {
    const { req, res } = context({ code: "c", state: "expected" });

    await GET(req, res);

    expect(signIn).toHaveBeenCalledWith(req, CITIZEN);
    expect(res.redirect).toHaveBeenCalledWith("/journeytype");
  });

  it.each(["/", "/journeytype"])("should start a new application when a citizen starting at %s has none", async (returnTo) => {
    const { req, res } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo });

    await GET(req, res);

    expect(listApplications).toHaveBeenCalledWith("a", expect.anything(), { include: "submitted" });
    expect(res.redirect).toHaveBeenCalledWith("/journeytype");
  });

  it("should start a new application, not the dashboard that would fail again, when the api cannot list at /", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "ECONNREFUSED" } });
    const { req, res } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/" });

    await GET(req, res);

    expect(res.redirect).toHaveBeenCalledWith("/journeytype");
    error.mockRestore();
  });

  it("should land a citizen starting with drafts only on Your applications", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [summary("d-1", "IN_PROGRESS"), summary("d-2", "IN_PROGRESS")] });
    const { req, res } = context({ code: "c", state: "expected" });

    await GET(req, res);

    expect(res.redirect).toHaveBeenCalledWith("/applications");
  });

  it("should land a citizen starting with only a submitted application on Your applications", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [summary("s-1", "RECEIVED")] });
    const { req, res } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/" });

    await GET(req, res);

    expect(res.redirect).toHaveBeenCalledWith("/applications");
  });

  it("should not fail the sign-in, and log only the error kind, when the api cannot list the applications", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "ECONNREFUSED" } });
    const { req, res } = context({ code: "c", state: "expected" });

    await GET(req, res);

    expect(signIn).toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith("/journeytype");
    expect(error).toHaveBeenCalledWith("Could not list the citizen's applications at sign-in: unavailable");
    error.mockRestore();
  });

  it("should send a citizen heading for a specific page there, with their newest draft open", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [summary("d-1", "IN_PROGRESS"), summary("d-2", "IN_PROGRESS")] });
    const { req, res, session } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/ajnewname" });

    await GET(req, res);

    expect(listApplications).toHaveBeenCalledWith("a", expect.anything(), {});
    expect(getJourney(session as unknown as Request["session"]).applicationId).toBe("d-1");
    expect(session.save).toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith("/ajnewname");
  });

  it("should hold the files the api lists for the newest draft it opens", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [summary("d-1", "IN_PROGRESS")] });
    vi.mocked(listDocuments).mockResolvedValue({
      ok: true,
      data: [{ id: "doc-1", field: "ajuploadsupporting_multiupload_1", name: "passport.pdf", mimeType: "application/pdf", sizeBytes: 10 }]
    });
    const { req, res, session } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/ajuploadsupporting" });

    await GET(req, res);

    expect(listDocuments).toHaveBeenCalledWith("d-1", "a", expect.anything());
    expect(getJourney(session as unknown as Request["session"]).uploads).toEqual({
      ajuploadsupporting_multiupload_1: [{ id: "doc-1", documentId: "doc-1", name: "passport.pdf", mimeType: "application/pdf", size: 10 }]
    });
    expect(res.redirect).toHaveBeenCalledWith("/ajuploadsupporting");
  });

  it("should not fail the sign-in, and leave the files unknown rather than empty, when the api cannot list them", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [summary("d-1", "IN_PROGRESS")] });
    vi.mocked(listDocuments).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "slow" } });
    const { req, res, session } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/ajnewname" });

    await GET(req, res);

    expect(getJourney(session as unknown as Request["session"]).applicationId).toBe("d-1");
    expect(getJourney(session as unknown as Request["session"]).uploads).toBeUndefined();
    expect(error).toHaveBeenCalledWith("Could not list the newest draft's documents at sign-in: unavailable");
    expect(res.redirect).toHaveBeenCalledWith("/ajnewname");
    error.mockRestore();
  });

  it("should send a citizen heading for a specific page there, opening nothing, when they have no draft", async () => {
    const { req, res, session } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/ajnewname" });

    await GET(req, res);

    expect(getJourney(session as unknown as Request["session"]).applicationId).toBeUndefined();
    expect(res.redirect).toHaveBeenCalledWith("/ajnewname");
  });

  it("should send a citizen heading for a specific page there when the api cannot list their drafts", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "slow" } });
    const { req, res } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/ajnewname" });

    await GET(req, res);

    expect(res.redirect).toHaveBeenCalledWith("/ajnewname");
    error.mockRestore();
  });

  it("should not leave the draft open when the session cannot be saved at sign-in", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [summary("d-1", "IN_PROGRESS")] });
    const { req, res, session } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/ajnewname" });
    session.save.mockImplementation((callback: (error?: Error) => void) => callback(new Error("redis is down")));

    await GET(req, res);

    expect(getJourney(session as unknown as Request["session"]).applicationId).toBeUndefined();
    expect(error).toHaveBeenCalledWith("Could not save the session while opening the newest draft at sign-in");
    expect(res.redirect).toHaveBeenCalledWith("/ajnewname");
    error.mockRestore();
  });

  it("should send a citizen coming back from paying to the payment return, not the dashboard", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [summary("draft-paid", "IN_PROGRESS")] });
    const { req, res } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/payment-return/draft-paid" });

    await GET(req, res);

    expect(listApplications).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith("/payment-return/draft-paid");
  });

  it("should start sign-in again when there is no flow in progress", async () => {
    const { req, res } = context({ code: "c", state: "expected" }, null);

    await GET(req, res);

    expect(res.redirect).toHaveBeenCalledWith("/login?retry=1");
    expect(completeLogin).not.toHaveBeenCalled();
  });

  it("should show a failure, not restart again, when a restarted sign-in comes back with no flow either", async () => {
    const { req, res } = context({ code: "c", state: "random.1" }, null);

    await GET(req, res);

    expect(res.redirect).not.toHaveBeenCalled();
    expect(res.status).toHaveBeenCalledWith(400);
    expect(res.render).toHaveBeenCalledWith("sign-in-failed", expect.objectContaining({ reason: expect.stringContaining("cookies") }));
  });

  it("should start sign-in again, to the same page, when the state belongs to another flow", async () => {
    const { req, res } = context({ code: "c", state: "from-another-tab" });

    await GET(req, res);

    expect(res.redirect).toHaveBeenCalledWith(`/login?returnTo=${encodeURIComponent("/journeytype")}`);
    expect(completeLogin).not.toHaveBeenCalled();
  });

  it("should spend the flow, so the same callback cannot be redeemed twice", async () => {
    const { req, res, session } = context({ code: "c", state: "expected" });

    await GET(req, res);

    expect((session.citizenSignIn as { flow?: unknown }).flow).toBeUndefined();
  });

  it("should say signing in was cancelled when IDAM reports access_denied, without signing in", async () => {
    const { req, res } = context({ error: "access_denied", error_description: "someone@example.com", state: "expected" });

    await GET(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(res.render).toHaveBeenCalledWith("sign-in-failed", expect.objectContaining({ reason: "Signing in was cancelled." }));
    expect(JSON.stringify(vi.mocked(res.render).mock.calls)).not.toContain("someone@example.com");
    expect(signIn).not.toHaveBeenCalled();
  });

  it("should not let an error link made by someone else spend the sign-in in progress", async () => {
    const { req, res, session } = context({ error: "access_denied" });

    await GET(req, res);

    expect((session.citizenSignIn as { flow?: unknown }).flow).toEqual(FLOW);
    expect(res.render).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith(`/login?returnTo=${encodeURIComponent("/journeytype")}`);
  });

  it("should leave the flow in place when the state does not match", async () => {
    const { req, res, session } = context({ code: "c", state: "from-another-tab" });

    await GET(req, res);

    expect((session.citizenSignIn as { flow?: unknown }).flow).toEqual(FLOW);
  });

  it("should refuse, and log only a summary, when the code exchange fails", async () => {
    const error = vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(completeLogin).mockRejectedValue(Object.assign(new Error("bad"), { error_description: "secret detail" }));
    const { req, res } = context({ code: "c", state: "expected" });

    await GET(req, res);

    expect(res.status).toHaveBeenCalledWith(403);
    expect(signIn).not.toHaveBeenCalled();
    expect(JSON.stringify(error.mock.calls)).not.toContain("secret detail");
    error.mockRestore();
  });

  it("should sign in a user without the citizen role, logging it without naming them", async () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.mocked(completeLogin).mockResolvedValue({ ...CITIZEN, roles: ["caseworker"] });
    const { req, res } = context({ code: "c", state: "expected" });

    await GET(req, res);

    expect(signIn).toHaveBeenCalled();
    expect(warn).toHaveBeenCalledWith("A user without the citizen role signed in");
    expect(JSON.stringify(warn.mock.calls)).not.toContain("uid-1");
    warn.mockRestore();
  });

  it("should check the return path again before redirecting", async () => {
    const { req, res } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "//evil.example" });

    await GET(req, res);

    // Made `/`, which for a citizen with no applications is the start of a new one.
    expect(res.redirect).toHaveBeenCalledWith("/journeytype");
  });
});

describe("GET /oauth2/callback security events", () => {
  // Every value a sign-in carries that could identify the citizen or their session.
  const PERSONAL = ["uid-1", "citizen@example.com", "203.0.113.9", "draft-paid", "sess-1", "access-token-1", "id-token-1", "code-1", "expected"];

  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.spyOn(console, "warn").mockImplementation(() => {});
    vi.spyOn(console, "error").mockImplementation(() => {});
    vi.mocked(completeLogin).mockResolvedValue({ ...CITIZEN, accessToken: "access-token-1", idToken: "id-token-1" });
    vi.mocked(signIn).mockResolvedValue();
    vi.mocked(listApplications).mockResolvedValue({ ok: true, data: [] });
  });

  it.each([
    ["a citizen signs in", { code: "code-1", state: "expected" }, CITIZEN.roles, { securityEvent: "sign-in", reason: "citizen" }],
    ["a user without the citizen role signs in", { code: "code-1", state: "expected" }, [], { securityEvent: "sign-in", reason: "no-citizen-role" }],
    [
      "IDAM reports the sign-in cancelled",
      { error: "access_denied", state: "expected" },
      CITIZEN.roles,
      { securityEvent: "sign-in-refused", reason: "cancelled" }
    ],
    ["IDAM reports another error", { error: "server_error", state: "expected" }, CITIZEN.roles, { securityEvent: "sign-in-refused", reason: "idam-error" }],
    ["the state belongs to another flow", { code: "code-1", state: "other" }, CITIZEN.roles, { securityEvent: "sign-in-refused", reason: "state-mismatch" }]
  ])("should log one line naming the route, and nothing personal, when %s", async (_case, query, roles, expected) => {
    vi.mocked(completeLogin).mockResolvedValue({ ...CITIZEN, roles, accessToken: "access-token-1", idToken: "id-token-1" });
    const { req, res } = eventContext(query);

    await GET(req, res);

    expect(securityEvents()).toEqual([{ ...expected, route: "/oauth2/callback" }]);
    expectNothingPersonal(PERSONAL);
  });

  it("should log a refused sign-in when the code exchange fails", async () => {
    vi.mocked(completeLogin).mockRejectedValue(new Error("bad code"));
    const { req, res } = eventContext({ code: "code-1", state: "expected" });

    await GET(req, res);

    expect(securityEvents()).toEqual([{ securityEvent: "sign-in-refused", reason: "code-exchange-failed", route: "/oauth2/callback" }]);
    expectNothingPersonal(PERSONAL);
  });

  it("should log a refused sign-in when there is no flow in progress", async () => {
    const { req, res } = eventContext({ code: "code-1", state: "expected" }, null);

    await GET(req, res);

    expect(securityEvents()).toEqual([{ securityEvent: "sign-in-refused", reason: "no-flow", route: "/oauth2/callback" }]);
  });

  it("should log a refused sign-in when a restarted sign-in comes back with no flow either", async () => {
    const { req, res } = eventContext({ code: "code-1", state: "random.1" }, null);

    await GET(req, res);

    expect(securityEvents()).toEqual([{ securityEvent: "sign-in-refused", reason: "cookies-not-kept", route: "/oauth2/callback" }]);
  });

  function eventContext(query: Record<string, unknown>, flow: typeof FLOW | null = FLOW) {
    const built = context(query, flow);
    Object.assign(built.req, {
      route: { path: "/oauth2/callback" },
      ip: "203.0.113.9",
      sessionID: "sess-1",
      user: { email: "citizen@example.com" }
    });
    built.session.draftId = "draft-paid";
    return built;
  }
});

function securityEvents(): unknown[] {
  return vi.mocked(console.info).mock.calls.map(([line]) => JSON.parse(String(line)));
}

function expectNothingPersonal(values: string[]): void {
  const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
  for (const value of values) expect(logged).not.toContain(value);
}

function context(query: Record<string, unknown>, flow: typeof FLOW | null = FLOW) {
  const save = vi.fn((callback: (error?: Error) => void) => callback());
  const session = { ...(flow ? { citizenSignIn: { flow } } : {}), save } as Record<string, unknown> & { save: typeof save };
  const res = { locals: { locale: "en" }, redirect: vi.fn(), status: vi.fn(), render: vi.fn() };
  res.status.mockReturnValue(res);
  const req = { query, session, originalUrl: `/oauth2/callback?${new URLSearchParams(query as Record<string, string>)}` };
  return { req: req as unknown as Request, res: res as unknown as Response & typeof res, session };
}

function summary(id: string, status: ApplicationSummary["status"]): ApplicationSummary {
  const isDraft = status === "IN_PROGRESS";
  return {
    id,
    kind: "adult",
    title: null,
    status,
    action: isDraft ? "CONTINUE" : "NONE",
    startedAt: "2026-12-01T09:00:00Z",
    updatedAt: isDraft ? "2026-12-02T09:00:00Z" : null,
    expiresAt: isDraft ? "2027-01-01T00:00:00Z" : null,
    submittedAt: isDraft ? null : "2026-12-03T09:00:00Z",
    reference: isDraft ? null : "KBDP2026-000123",
    isDeletable: isDraft,
    isPaid: false,
    nextStep: null
  };
}
