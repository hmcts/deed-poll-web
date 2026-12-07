import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { beginLogin } from "../auth/idam.js";
import { GET } from "./login.js";

vi.mock("../auth/idam.js", () => ({ beginLogin: vi.fn() }));

const FLOW = { codeVerifier: "v", state: "s", returnTo: "/journeytype" };

describe("GET /login", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(beginLogin).mockResolvedValue({ authorizationUrl: "https://idam.example/o/authorize?x=1", flow: FLOW });
  });

  it("should save the flow before sending the browser to IDAM", async () => {
    const { req, res, session } = context({ returnTo: "/journeytype" });

    await GET(req, res);

    expect(session.citizenSignIn).toEqual({ flow: FLOW });
    expect(session.save).toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith("https://idam.example/o/authorize?x=1");
  });

  it("should pass IDAM the checked return path and the page's language", async () => {
    const { req, res } = context({ returnTo: "https://evil.example" }, "cy");

    await GET(req, res);

    expect(beginLogin).toHaveBeenCalledWith(expect.anything(), "/", "cy", false);
  });

  it("should send a citizen who is already signed in straight on", async () => {
    const { req, res } = context({ returnTo: "/check-answers" }, "en", { citizen: { uid: "u" } });

    await GET(req, res);

    expect(beginLogin).not.toHaveBeenCalled();
    expect(res.redirect).toHaveBeenCalledWith("/check-answers");
  });

  it("should show an error rather than go to IDAM when the session cannot be saved", async () => {
    const { req, res, session } = context({});
    session.save.mockImplementation((callback: (error?: Error) => void) => callback(new Error("store down")));

    await GET(req, res);

    expect(res.status).toHaveBeenCalledWith(500);
    expect(res.redirect).not.toHaveBeenCalled();
  });
});

function context(query: Record<string, unknown>, locale = "en", signIn?: Record<string, unknown>) {
  const session = {
    ...(signIn ? { citizenSignIn: signIn } : {}),
    save: vi.fn((callback: (error?: Error) => void) => callback())
  } as Record<string, unknown> & { save: ReturnType<typeof vi.fn>; citizenSignIn?: unknown };
  const res = { locals: { locale }, redirect: vi.fn(), status: vi.fn(), render: vi.fn() };
  res.status.mockReturnValue(res);
  return { req: { query, session } as unknown as Request, res: res as unknown as Response & typeof res, session };
}
