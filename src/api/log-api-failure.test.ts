import type { ApiError } from "@hmcts/deed-poll-api-client";
import { afterEach, beforeEach, describe, expect, it, type MockInstance, vi } from "vitest";
import { logApiFailure } from "./log-api-failure.js";

const DRAFT_ID = "3f2b8c1e-9a4d-4e7b-8c2a-1d5e6f7a8b9c";

describe("logApiFailure", () => {
  let logged: MockInstance<typeof console.error>;

  beforeEach(() => {
    logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
  });

  afterEach(() => {
    logged.mockRestore();
  });

  it("should log a draft that broke the contract with the fields it lacked, which is what 2026-12-11 needed", () => {
    const error: ApiError = {
      kind: "invalid-response",
      status: 200,
      message: "POST /citizen/applications returned an unexpected shape (updated_at)"
    };

    logApiFailure({ method: "POST", path: "/citizen/applications", error });

    expect(logged).toHaveBeenCalledWith(
      "deed-poll-api POST /citizen/applications failed: invalid-response (200): POST /citizen/applications returned an unexpected shape (updated_at)"
    );
  });

  it("should replace a draft's id in the path and in the message", () => {
    const error: ApiError = {
      kind: "invalid-response",
      status: 200,
      message: `PATCH /citizen/applications/${DRAFT_ID} returned an unexpected shape (revision)`
    };

    logApiFailure({ method: "PATCH", path: `/citizen/applications/${DRAFT_ID}`, error });

    const line = String(logged.mock.calls[0]?.[0]);
    expect(line).not.toContain(DRAFT_ID);
    expect(line).toBe(
      "deed-poll-api PATCH /citizen/applications/{id} failed: invalid-response (200): PATCH /citizen/applications/{id} returned an unexpected shape (revision)"
    );
  });

  it("should never write the message of an api refusal, which can name the citizen's answers", () => {
    const error: ApiError = { kind: "validation", status: 400, message: "secret answer", fieldErrors: [{ field: "a", message: "secret answer" }] };

    logApiFailure({ method: "POST", path: "/citizen/applications", error });

    expect(logged).toHaveBeenCalledWith("deed-poll-api POST /citizen/applications failed: validation (400)");
    expect(String(logged.mock.calls[0]?.[0])).not.toContain("secret");
  });

  it("should log a 5xx with its status only", () => {
    logApiFailure({ method: "GET", path: "/citizen/applications", error: { kind: "unavailable", status: 503, message: "from the body" } });

    expect(logged).toHaveBeenCalledWith("deed-poll-api GET /citizen/applications failed: unavailable (503)");
  });

  it("should log the adapter's own words for a timeout and a refused connection", () => {
    logApiFailure({ method: "GET", path: "/citizen/applications", error: { kind: "timeout", message: "deed-poll-api did not respond in time" } });
    logApiFailure({ method: "GET", path: "/citizen/applications", error: { kind: "unavailable", message: "deed-poll-api could not be reached" } });

    expect(logged.mock.calls.map((call) => call[0])).toEqual([
      "deed-poll-api GET /citizen/applications failed: timeout: deed-poll-api did not respond in time",
      "deed-poll-api GET /citizen/applications failed: unavailable: deed-poll-api could not be reached"
    ]);
  });

  it.each(["not-found", "conflict", "unauthorized", "payment-required", "too-large"] as const)("should not log %s, an answer the journey handles", (kind) => {
    logApiFailure({ method: "GET", path: `/citizen/applications/${DRAFT_ID}`, error: { kind, status: 409, message: "x" } });

    expect(logged).not.toHaveBeenCalled();
  });
});
