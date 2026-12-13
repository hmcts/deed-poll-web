import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { signIn } from "../../auth/citizen-session.js";
import { completeLogin } from "../../auth/idam.js";
import { resumeSavedApplication } from "../../journey/resume.js";
import { GET } from "./callback.js";

vi.mock("../../journey/resume.js");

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
    vi.mocked(signIn).mockResolvedValue();
    vi.mocked(resumeSavedApplication).mockResolvedValue(undefined);
  });

  it("should sign the citizen in and send them where they were going", async () => {
    const { req, res } = context({ code: "c", state: "expected" });

    await GET(req, res);

    expect(signIn).toHaveBeenCalledWith(req, CITIZEN);
    expect(res.redirect).toHaveBeenCalledWith("/journeytype");
  });

  it("should send a citizen who was only starting to their saved application", async () => {
    vi.mocked(resumeSavedApplication).mockResolvedValue("/ajyourself");
    const { req, res } = context({ code: "c", state: "expected" });

    await GET(req, res);

    expect(resumeSavedApplication).toHaveBeenCalledWith(req, "a");
    expect(res.redirect).toHaveBeenCalledWith("/ajyourself");
  });

  it("should open the saved application but still go to the page the citizen was heading for", async () => {
    vi.mocked(resumeSavedApplication).mockResolvedValue("/ajyourself");
    const { req, res } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/check-answers" });

    await GET(req, res);

    expect(resumeSavedApplication).toHaveBeenCalledWith(req, "a");
    expect(res.redirect).toHaveBeenCalledWith("/check-answers");
  });

  it("should not open the newest saved application when the citizen is coming back from paying for one", async () => {
    vi.mocked(resumeSavedApplication).mockResolvedValue("/ajyourself");
    const { req, res } = context({ code: "c", state: "expected" }, { ...FLOW, returnTo: "/payment-return/draft-paid" });

    await GET(req, res);

    expect(resumeSavedApplication).not.toHaveBeenCalled();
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

    expect(res.redirect).toHaveBeenCalledWith("/");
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
    vi.mocked(resumeSavedApplication).mockResolvedValue(undefined);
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
  const session: Record<string, unknown> = flow ? { citizenSignIn: { flow } } : {};
  const res = { locals: { locale: "en" }, redirect: vi.fn(), status: vi.fn(), render: vi.fn() };
  res.status.mockReturnValue(res);
  const req = { query, session, originalUrl: `/oauth2/callback?${new URLSearchParams(query as Record<string, string>)}` };
  return { req: req as unknown as Request, res: res as unknown as Response & typeof res, session };
}
