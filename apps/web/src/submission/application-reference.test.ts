import { type Application, getApplication } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applicationReference } from "./application-reference.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({ getApplication: vi.fn() }));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };

describe("applicationReference", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(getApplication).mockResolvedValue({ ok: true, data: application("KBDP2026-000123") });
  });

  it("should use the reference the journey already holds without calling the API", async () => {
    const reference = await applicationReference(submitted(), CONFIG);

    expect(reference).toBe("KBDP2026-000123");
    expect(getApplication).not.toHaveBeenCalled();
  });

  it("should read the reference back from the API when the submit response was lost", async () => {
    const state = submittedWithoutReference();

    const reference = await applicationReference(state, CONFIG);

    expect(reference).toBe("KBDP2026-000123");
    expect(getApplication).toHaveBeenCalledWith("app-1", CONFIG);
  });

  it("should record a reference read back from the API so a reload does not ask again", async () => {
    const state = submittedWithoutReference();

    await applicationReference(state, CONFIG);
    await applicationReference(state, CONFIG);

    expect(state.reference).toBe("KBDP2026-000123");
    expect(getApplication).toHaveBeenCalledTimes(1);
  });

  it("should not ask about an application that does not exist yet", async () => {
    const reference = await applicationReference({ answers: {}, visited: [] }, CONFIG);

    expect(reference).toBeNull();
    expect(getApplication).not.toHaveBeenCalled();
  });

  it("should return null rather than a placeholder when the API has no reference for the application", async () => {
    vi.mocked(getApplication).mockResolvedValue({ ok: true, data: application(null) });

    const reference = await applicationReference(submittedWithoutReference(), CONFIG);

    expect(reference).toBeNull();
  });

  it("should return null when the API cannot be asked", async () => {
    vi.mocked(getApplication).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });
    const state = submittedWithoutReference();

    const reference = await applicationReference(state, CONFIG);

    expect(reference).toBeNull();
    expect(state.reference).toBeUndefined();
  });
});

function application(reference: string | null): Application {
  return {
    id: "app-1",
    status: reference ? "submitted" : "draft",
    answers: {},
    citizenship: null,
    reference,
    createdAt: "2026-09-05T09:00:00.000Z"
  };
}

/** A journey whose application has been submitted and whose reference was returned. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}

/** A draft was created and submitted, but the response carrying the reference never arrived. */
function submittedWithoutReference(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1" };
}
