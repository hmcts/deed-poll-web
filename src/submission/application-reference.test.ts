import { submitApplication } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { applicationReference } from "./application-reference.js";

vi.mock("@hmcts/deed-poll-api-client", () => ({ submitApplication: vi.fn() }));

const CONFIG = { baseUrl: "http://deed-poll-api.test", timeoutMs: 500 };
const TOKEN = "citizen-token";

describe("applicationReference", () => {
  beforeEach(() => {
    vi.clearAllMocks();
    vi.mocked(submitApplication).mockResolvedValue({ ok: true, data: { reference: "KBDP2026-000123" } });
  });

  it("should use the reference the journey already holds without calling the API", async () => {
    const reference = await applicationReference(submitted(), TOKEN, CONFIG);

    expect(reference).toBe("KBDP2026-000123");
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("should read the reference back through the submit replay when the submit response was lost", async () => {
    const state = submittedWithoutReference();

    const reference = await applicationReference(state, TOKEN, CONFIG);

    expect(reference).toBe("KBDP2026-000123");
    expect(submitApplication).toHaveBeenCalledWith("app-1", TOKEN, CONFIG);
  });

  it("should record a reference read back from the API so a reload does not ask again", async () => {
    const state = submittedWithoutReference();

    await applicationReference(state, TOKEN, CONFIG);
    await applicationReference(state, TOKEN, CONFIG);

    expect(state.reference).toBe("KBDP2026-000123");
    expect(submitApplication).toHaveBeenCalledTimes(1);
  });

  it("should not ask about an application that does not exist yet", async () => {
    const reference = await applicationReference({ answers: {}, visited: [] }, TOKEN, CONFIG);

    expect(reference).toBeNull();
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("should return null rather than a placeholder when the API will not submit the draft", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "payment-required", status: 402, message: "unpaid" } });

    const reference = await applicationReference(submittedWithoutReference(), TOKEN, CONFIG);

    expect(reference).toBeNull();
  });

  it("should not ask without a signed-in citizen", async () => {
    const reference = await applicationReference(submittedWithoutReference(), undefined, CONFIG);

    expect(reference).toBeNull();
    expect(submitApplication).not.toHaveBeenCalled();
  });

  it("should return null when the API cannot be asked", async () => {
    vi.mocked(submitApplication).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "down" } });
    const state = submittedWithoutReference();

    const reference = await applicationReference(state, TOKEN, CONFIG);

    expect(reference).toBeNull();
    expect(state.reference).toBeUndefined();
  });
});

/** A journey whose application has been submitted and whose reference was returned. */
function submitted(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1", reference: "KBDP2026-000123" };
}

/** A draft was created and submitted, but the response carrying the reference never arrived. */
function submittedWithoutReference(): JourneyState {
  return { answers: {}, visited: [], applicationId: "app-1" };
}
