import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { openDraft } from "../../journey/draft-session.js";
import { noteExpiry } from "../../journey/saved-until.js";
import { GET } from "./save-and-return.js";

describe("GET /save-and-return", () => {
  it("should say until when the answers are saved and how to come back, without signing out", async () => {
    vi.mocked(openDraft).mockImplementationOnce(async (req) => {
      noteExpiry(req, "2027-01-03T10:00:00Z");
      return { ok: true };
    });
    const { req, res } = context();

    await GET(req, res, vi.fn());

    expect(res.render).toHaveBeenCalledWith(
      "save-and-return",
      expect.objectContaining({ savedUntil: "Your answers are saved until 3 January 2027.", continuePath: "/journeytype" })
    );
    expect(req.session.destroy).not.toHaveBeenCalled();
  });
});

function context() {
  const session = { destroy: vi.fn(), save: vi.fn() };
  const res = { locals: { locale: "en" }, render: vi.fn() };
  return { req: { session } as unknown as Request, res: res as unknown as Response & typeof res };
}
