import { beforeEach, describe, expect, it, vi } from "vitest";

const flush = vi.fn();
const appInsights: { defaultClient?: { flush: typeof flush } } = {};

vi.mock("applicationinsights", () => ({ default: appInsights }));

const { flushTelemetry } = await import("./flush-telemetry.js");

describe("flushTelemetry", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should flush the default client when Application Insights is initialised", async () => {
    // Arrange
    flush.mockResolvedValue(undefined);
    appInsights.defaultClient = { flush };

    // Act
    await flushTelemetry();

    // Assert
    expect(flush).toHaveBeenCalledOnce();
  });

  it("should resolve without flushing when Application Insights is not initialised", async () => {
    // Arrange
    appInsights.defaultClient = undefined;

    // Act
    await flushTelemetry();

    // Assert
    expect(flush).not.toHaveBeenCalled();
  });
});
