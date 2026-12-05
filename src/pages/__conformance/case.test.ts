import { getJourney } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { openDraft } from "../../journey/draft-session.js";
import { GET } from "./case.js";

vi.mock("../../journey/draft-session.js", () => ({ openDraft: vi.fn() }));

describe("GET /__conformance/case", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.stubEnv("NODE_ENV", "test");
  });
  afterEach(() => vi.unstubAllEnvs());

  it("should report the citizenship record held in the draft, and never the answers", async () => {
    const req = { session: {} } as unknown as Request;
    vi.mocked(openDraft).mockImplementation(async (r) => {
      const state = getJourney(r.session);
      state.answers = { forenames: "Alex" };
      state.citizenship = { section: "british", provenance: "derived" } as never;
      return { ok: true };
    });
    const { res, body } = fakeResponse();

    await GET(req, res);

    expect(openDraft).toHaveBeenCalledWith(req);
    expect(body()).toMatchObject({ recorded: true, nationalitySection: "british", nationalitySubject: null });
    expect(JSON.stringify(body())).not.toContain("Alex");
  });

  it("should answer 404 without opening a draft in production", async () => {
    vi.stubEnv("NODE_ENV", "production");
    const { res, status } = fakeResponse();

    await GET({ session: {} } as unknown as Request, res);

    expect(status()).toBe(404);
    expect(openDraft).not.toHaveBeenCalled();
  });
});

function fakeResponse() {
  let sent: unknown;
  let code = 200;
  const res = {
    set: () => res,
    json: (value: unknown) => {
      sent = value;
      return res;
    },
    status: (value: number) => {
      code = value;
      return res;
    },
    end: () => {
      code = code === 200 ? 404 : code;
      return res;
    }
  } as unknown as Response;
  return { res, body: () => sent, status: () => code };
}
