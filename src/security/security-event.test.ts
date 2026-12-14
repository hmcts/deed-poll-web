import { afterEach, describe, expect, it, vi } from "vitest";
import { recordSecurityEvent } from "./security-event.js";

describe("recordSecurityEvent", () => {
  afterEach(() => {
    vi.restoreAllMocks();
  });

  it("should write one structured console line, which App Insights collects, holding the event, its reason and the route pattern", () => {
    // Arrange
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    // Act
    recordSecurityEvent({ name: "csrf-refused", reason: "wrong-token" }, "/payment-return/:draftId");

    // Assert
    expect(info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(info.mock.calls[0]?.[0] as string)).toEqual({
      securityEvent: "csrf-refused",
      reason: "wrong-token",
      route: "/payment-return/:draftId"
    });
  });

  it("should say the request was unrouted when no route has matched, rather than fall back to the raw URL", () => {
    // Arrange
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    // Act
    recordSecurityEvent({ name: "rate-limited", reason: "posts" });

    // Assert
    expect(JSON.parse(info.mock.calls[0]?.[0] as string)).toEqual({ securityEvent: "rate-limited", reason: "posts", route: "unrouted" });
  });
});
