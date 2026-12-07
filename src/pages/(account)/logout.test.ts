import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endSession } from "../../auth/citizen-session.js";
import { endSessionUrl } from "../../auth/idam.js";
import { GET, POST } from "./logout.js";

vi.mock("../../auth/idam.js", () => ({ endSessionUrl: vi.fn() }));
vi.mock("../../auth/citizen-session.js", () => ({ endSession: vi.fn() }));

describe("/logout", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(endSession).mockResolvedValue("id-token");
  });

  it("should only show a button on a GET, and sign nobody out", () => {
    const res = { render: vi.fn() };

    GET({} as Request, res as unknown as Response);

    expect(res.render).toHaveBeenCalledWith("logout", expect.anything());
    expect(endSession).not.toHaveBeenCalled();
  });

  it("should end the session here before sending the browser to IDAM's end-session", async () => {
    vi.mocked(endSessionUrl).mockResolvedValue("https://idam.example/o/endSession?id_token_hint=id-token");
    const res = { redirect: vi.fn(), set: vi.fn() };

    await POST({} as Request, res as unknown as Response);

    expect(vi.mocked(endSession).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(endSessionUrl).mock.invocationCallOrder[0] ?? 0);
    expect(endSessionUrl).toHaveBeenCalledWith(expect.anything(), "id-token", "/signed-out");
    expect(res.redirect).toHaveBeenCalledWith(303, "https://idam.example/o/endSession?id_token_hint=id-token");
    expect(res.set).toHaveBeenCalledWith("Clear-Site-Data", '"cache"');
  });

  it("should go to the signed-out page when IDAM cannot be reached", async () => {
    vi.mocked(endSessionUrl).mockResolvedValue(undefined);
    const res = { redirect: vi.fn(), set: vi.fn() };

    await POST({} as Request, res as unknown as Response);

    expect(res.redirect).toHaveBeenCalledWith(303, "/signed-out");
  });
});
