import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./index.js";

describe("/eligibility", () => {
  it("should ask the nationality question with /ajnationality's four options", () => {
    const { res } = context();

    GET({} as Request, res);

    const [, locals] = vi.mocked(res.render).mock.calls[0] as [string, { items: { value: string }[] }];
    expect(locals.items.map((item) => item.value)).toEqual([
      "British citizen",
      "British dependent territories citizen",
      "Commonwealth citizen",
      "None of these"
    ]);
  });

  it("should send an eligible answer to sign in, and on to the first question after it", () => {
    const { req, res, session } = context({ ajnationality_radios_1: "British citizen" });

    POST(req, res);

    expect(session.eligibility).toEqual({ nationality: "British citizen" });
    expect(res.redirect).toHaveBeenCalledWith(303, `/login?returnTo=${encodeURIComponent("/journeytype")}`);
  });

  it("should warn before sign-in when the answer is None of these", () => {
    const { req, res } = context({ ajnationality_radios_1: "None of these" });

    POST(req, res);

    expect(res.redirect).toHaveBeenCalledWith(303, "/eligibility/may-not-be-eligible");
  });

  it("should show an error, and record nothing, for no answer or a crafted one", () => {
    for (const body of [{}, { ajnationality_radios_1: "Martian" }]) {
      const { req, res, session } = context(body);

      POST(req, res);

      expect(res.status).toHaveBeenCalledWith(400);
      expect(session.eligibility).toBeUndefined();
    }
  });
});

function context(body: Record<string, unknown> = {}) {
  const session: Record<string, unknown> = {};
  const res = { locals: { locale: "en" }, render: vi.fn(), redirect: vi.fn(), status: vi.fn() };
  res.status.mockReturnValue(res);
  return { req: { body, session } as unknown as Request, res: res as unknown as Response & typeof res, session };
}
