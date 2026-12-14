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

  it("should replace a draft's and a file's id that are not UUIDs, which the contract allows", () => {
    const error: ApiError = {
      kind: "invalid-response",
      status: 200,
      message: "DELETE /citizen/applications/draft_Xk29Lq/documents/doc_7pQ2zR returned a body that is not JSON"
    };

    logApiFailure({ method: "DELETE", path: "/citizen/applications/draft_Xk29Lq/documents/doc_7pQ2zR", error });

    const line = String(logged.mock.calls[0]?.[0]);
    expect(line).not.toContain("draft_Xk29Lq");
    expect(line).not.toContain("doc_7pQ2zR");
    expect(line).toBe(
      "deed-poll-api DELETE /citizen/applications/{id}/documents/{id} failed: invalid-response (200): DELETE /citizen/applications/{id}/documents/{id} returned a body that is not JSON"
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

    expect(logged).toHaveBeenCalledWith("deed-poll-api POST /citizen/applications failed: validation (400): fields a");
    expect(String(logged.mock.calls[0]?.[0])).not.toContain("secret");
  });

  it("should name the fields a refused submit gave, once each, so a paid application's refusal can be diagnosed", () => {
    const error: ApiError = {
      kind: "validation",
      status: 400,
      message: "The application is not complete",
      fieldErrors: [
        { field: "contacttelephonenumber_number_1", message: "This answer is too long" },
        { field: "applicantsaddress_address_1", message: "The address is incomplete" },
        { field: "contacttelephonenumber_number_1", message: "This answer is too long" },
        { field: "citizenship.section", message: "This answer is not one of the choices" }
      ]
    };

    logApiFailure({ method: "POST", path: `/citizen/applications/${DRAFT_ID}/submit`, error });

    expect(logged).toHaveBeenCalledWith(
      "deed-poll-api POST /citizen/applications/{id}/submit failed: validation (400): fields contacttelephonenumber_number_1, applicantsaddress_address_1, citizenship.section"
    );
  });

  it("should write a field name that does not look like a key as a question mark", () => {
    const error: ApiError = {
      kind: "validation",
      status: 400,
      message: "x",
      fieldErrors: [
        { field: "Alex Rivers", message: "x" },
        { field: "alex@example.com", message: "x" }
      ]
    };

    logApiFailure({ method: "POST", path: "/citizen/applications", error });

    expect(logged).toHaveBeenCalledWith("deed-poll-api POST /citizen/applications failed: validation (400): fields ?");
  });

  it("should bound the number of field names it writes", () => {
    const fieldErrors = Array.from({ length: 30 }, (_, index) => ({ field: `field_${index}`, message: "x" }));

    logApiFailure({ method: "POST", path: "/citizen/applications", error: { kind: "validation", status: 400, message: "x", fieldErrors } });

    const line = String(logged.mock.calls[0]?.[0]);
    expect(line).toContain("field_24 and 5 more");
    expect(line).not.toContain("field_25");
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
