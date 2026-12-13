import { describe, expect, it, vi } from "vitest";
import { recordSecurityEvent } from "./security-event.js";

describe("recordSecurityEvent", () => {
  it("should write one structured line holding the event, its reason and the route pattern", () => {
    const logger = { info: vi.fn() };

    recordSecurityEvent({ name: "csrf-refused", reason: "wrong-token" }, "/payment-return/:draftId", logger);

    expect(logger.info).toHaveBeenCalledTimes(1);
    expect(JSON.parse(logger.info.mock.calls[0]?.[0] as string)).toEqual({
      securityEvent: "csrf-refused",
      reason: "wrong-token",
      route: "/payment-return/:draftId"
    });
  });

  it("should say the request was unrouted when no route has matched, rather than fall back to the raw URL", () => {
    const logger = { info: vi.fn() };

    recordSecurityEvent({ name: "rate-limited", reason: "posts" }, undefined, logger);

    expect(JSON.parse(logger.info.mock.calls[0]?.[0] as string)).toEqual({ securityEvent: "rate-limited", reason: "posts", route: "unrouted" });
  });

  it("should write to the console by default, which App Insights collects", () => {
    const info = vi.spyOn(console, "info").mockImplementation(() => {});

    recordSecurityEvent({ name: "sign-out", reason: "requested" }, "/logout");

    expect(info).toHaveBeenCalledWith(JSON.stringify({ securityEvent: "sign-out", reason: "requested", route: "/logout" }));
    info.mockRestore();
  });
});
