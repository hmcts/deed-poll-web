import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endSession } from "./citizen-session.js";
import { endSessionUrl } from "./idam.js";
import { signOut } from "./sign-out.js";

vi.mock("./idam.js", () => ({ endSessionUrl: vi.fn() }));
vi.mock("./idam-settings.js", () => ({ readIdamSettings: vi.fn(() => ({})) }));
vi.mock("./citizen-session.js", () => ({ endSession: vi.fn() }));

describe("signOut", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.spyOn(console, "info").mockImplementation(() => {});
    vi.mocked(endSession).mockResolvedValue("id-token-9");
    vi.mocked(endSessionUrl).mockResolvedValue("https://idam.example/o/endSession?id_token_hint=id-token-9");
  });

  it("should end the session here, then at IDAM", async () => {
    const { req, res } = context();

    await signOut(req, res);

    expect(endSession).toHaveBeenCalledWith(req);
    expect(res.redirect).toHaveBeenCalledWith(303, "https://idam.example/o/endSession?id_token_hint=id-token-9");
  });

  it("should land on the signed-out page when IDAM cannot be discovered", async () => {
    vi.mocked(endSessionUrl).mockResolvedValue(undefined);
    const { req, res } = context();

    await signOut(req, res);

    expect(res.redirect).toHaveBeenCalledWith(303, "/signed-out");
  });

  it("should log one sign-out naming the route, and neither the token, the session nor the address", async () => {
    const { req, res } = context();

    await signOut(req, res);

    expect(vi.mocked(console.info).mock.calls.map(([line]) => JSON.parse(String(line)))).toEqual([
      { securityEvent: "sign-out", reason: "requested", route: "/logout" }
    ]);
    const logged = JSON.stringify(vi.mocked(console.info).mock.calls);
    for (const value of ["id-token-9", "sess-9", "203.0.113.9", "uid-9"]) expect(logged).not.toContain(value);
  });
});

function context() {
  const req = { route: { path: "/logout" }, ip: "203.0.113.9", sessionID: "sess-9", session: { citizenSignIn: { citizen: { uid: "uid-9" } } } };
  const res = { set: vi.fn(), redirect: vi.fn() };
  return { req: req as unknown as Request, res: res as unknown as Response & typeof res };
}
