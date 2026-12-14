import { getDraft, listDrafts } from "@hmcts/deed-poll-api-client";
import type { Request } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { resumeSavedApplication } from "./resume.js";

vi.mock("@hmcts/deed-poll-api-client");

const CONFIG = { baseUrl: "http://api", timeoutMs: 100, serviceToken: async () => ({ ok: true as const, token: "s2s" }) };

describe("resumeSavedApplication", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should open the most recently saved draft and land on its next unanswered page", async () => {
    vi.mocked(listDrafts).mockResolvedValue({
      ok: true,
      data: [
        { id: "old", updatedAt: "2026-12-01T09:00:00Z", expiresAt: "2027-01-01T00:00:00Z" },
        { id: "new", updatedAt: "2026-12-04T09:00:00Z", expiresAt: "2027-01-03T00:00:00Z" }
      ]
    });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft("new", { journeytype_radios_1: "Adult" }, ["/journeytype"]) });
    const { req, session } = request();

    const landing = await resumeSavedApplication(req, "token", CONFIG);

    expect(getDraft).toHaveBeenCalledWith("new", "token", CONFIG);
    expect(landing).toBe("/ajyourself");
    expect((session.deedPollJourney as { applicationId: string }).applicationId).toBe("new");
    expect(session.save).toHaveBeenCalled();
  });

  it("should not let a payment hand-over marker for another draft survive the resume", async () => {
    vi.mocked(listDrafts).mockResolvedValue({ ok: true, data: [{ id: "new", updatedAt: "2026-12-04T09:00:00Z", expiresAt: "2027-01-03T00:00:00Z" }] });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft("new", {}, []) });
    const { req, session } = request();
    session.deedPollJourney = { answers: {}, visited: [], paymentHandedOver: { applicationId: "old", at: 1 } };

    await resumeSavedApplication(req, "token", CONFIG);

    expect(session.deedPollJourney).not.toHaveProperty("paymentHandedOver");
  });

  it("should keep none of the answers on the session", async () => {
    vi.mocked(listDrafts).mockResolvedValue({ ok: true, data: [{ id: "d", updatedAt: "2026-12-04T09:00:00Z", expiresAt: "2027-01-03T00:00:00Z" }] });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft("d", { journeytype_radios_1: "Adult" }, ["/journeytype"]) });
    const { req, session } = request();

    await resumeSavedApplication(req, "token", CONFIG);

    expect(JSON.stringify(session.deedPollJourney)).not.toContain("Adult");
  });

  it("should land nowhere in particular when the citizen has no draft", async () => {
    vi.mocked(listDrafts).mockResolvedValue({ ok: true, data: [] });
    const { req } = request();

    const landing = await resumeSavedApplication(req, "token", CONFIG);

    expect(landing).toBeUndefined();
    expect(getDraft).not.toHaveBeenCalled();
  });

  it("should not fail the sign-in when the api cannot say", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(listDrafts).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "ECONNREFUSED" } });
    const { req } = request();

    const landing = await resumeSavedApplication(req, "token", CONFIG);

    expect(landing).toBeUndefined();
    expect(logged).toHaveBeenCalledWith("Could not look for a saved application at sign-in: unavailable");
    logged.mockRestore();
  });

  it("should not fail the sign-in, or leave a draft open, when the session cannot be saved", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(listDrafts).mockResolvedValue({ ok: true, data: [{ id: "d", updatedAt: "2026-12-04T09:00:00Z", expiresAt: "2027-01-03T00:00:00Z" }] });
    vi.mocked(getDraft).mockResolvedValue({ ok: true, data: draft("d", {}, []) });
    const { req, session } = request();
    session.save = vi.fn((callback: (error?: Error) => void) => callback(new Error("redis down")));

    const landing = await resumeSavedApplication(req, "token", CONFIG);

    expect(landing).toBeUndefined();
    expect((session.deedPollJourney as { applicationId?: string }).applicationId).toBeUndefined();
    logged.mockRestore();
  });

  it("should not fail the sign-in when the newest draft cannot be read", async () => {
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    vi.mocked(listDrafts).mockResolvedValue({ ok: true, data: [{ id: "d", updatedAt: "2026-12-04T09:00:00Z", expiresAt: "2027-01-03T00:00:00Z" }] });
    vi.mocked(getDraft).mockResolvedValue({ ok: false, error: { kind: "not-found", message: "gone" } });
    const { req, session } = request();

    const landing = await resumeSavedApplication(req, "token", CONFIG);

    expect(landing).toBeUndefined();
    expect(session.deedPollJourney).toBeUndefined();
    logged.mockRestore();
  });
});

function draft(id: string, answers: Record<string, string>, progress: string[]) {
  return {
    id,
    answers,
    progress,
    citizenship: null,
    revision: 2,
    createdAt: "2026-12-01T09:00:00Z",
    updatedAt: "2026-12-04T09:00:00Z",
    expiresAt: "2027-01-03T00:00:00Z"
  };
}

function request() {
  const session: Record<string, unknown> = { save: vi.fn((callback: (error?: Error) => void) => callback()) };
  return { req: { session } as unknown as Request, session };
}
