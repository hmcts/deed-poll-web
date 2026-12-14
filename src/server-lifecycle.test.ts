import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installProcessHandlers, shutdownGracefully } from "./server-lifecycle.js";

describe("installProcessHandlers", () => {
  it("should exit non-zero on an unhandled rejection", () => {
    // Arrange
    const { proc, exit, logger } = fakeProcess();
    installProcessHandlers(proc, logger);

    // Act
    proc.emit("unhandledRejection", new TypeError("boom"));

    // Assert
    expect(exit).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalledWith("Unhandled promise rejection; exiting. TypeError: boom");
  });

  it("should exit non-zero on an uncaught exception", () => {
    // Arrange
    const { proc, exit, logger } = fakeProcess();
    installProcessHandlers(proc, logger);

    // Act
    proc.emit("uncaughtException", new RangeError("bang"));

    // Assert
    expect(exit).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalledWith("Uncaught exception; exiting. RangeError: bang");
  });

  it("should log neither the stack nor the value of a fault", () => {
    // Arrange
    const { proc, logger } = fakeProcess();
    installProcessHandlers(proc, logger);
    const error = new Error("failed");
    error.stack = "Error: failed\n    at citizen@example.com";

    // Act
    proc.emit("uncaughtException", error);
    proc.emit("unhandledRejection", { email: "citizen@example.com" });

    // Assert
    const logged = JSON.stringify(logger.error.mock.calls);
    expect(logged).not.toContain("citizen@example.com");
    expect(logger.error).toHaveBeenLastCalledWith("Unhandled promise rejection; exiting. non-error value of type object");
  });
});

describe("shutdownGracefully", () => {
  beforeEach(() => {
    vi.useFakeTimers();
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should stop accepting connections and close idle ones", () => {
    // Arrange
    const server = fakeServer();
    const shutdown = shutdownGracefully(server, { exit: vi.fn(), isProduction: true, logger: silentLogger() });

    // Act
    shutdown();

    // Assert
    expect(server.close).toHaveBeenCalledOnce();
    expect(server.closeIdleConnections).toHaveBeenCalledOnce();
  });

  it("should exit cleanly once the server has closed", () => {
    // Arrange
    const server = fakeServer();
    const exit = vi.fn();
    const shutdown = shutdownGracefully(server, { exit, isProduction: true, logger: silentLogger() });

    // Act
    shutdown();
    server.finishClosing();

    // Assert
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("should exit by the ten second deadline in production when connections stay open", () => {
    // Arrange
    const exit = vi.fn();
    const shutdown = shutdownGracefully(fakeServer(), { exit, isProduction: true, logger: silentLogger() });

    // Act
    shutdown();
    vi.advanceTimersByTime(9_999);
    const exitedEarly = exit.mock.calls.length > 0;
    vi.advanceTimersByTime(1);

    // Assert
    expect(exitedEarly).toBe(false);
    expect(exit).toHaveBeenCalledWith(1);
  });

  it("should still exit after one second outside production", () => {
    // Arrange
    const exit = vi.fn();
    const shutdown = shutdownGracefully(fakeServer(), { exit, isProduction: false, logger: silentLogger() });

    // Act
    shutdown();
    vi.advanceTimersByTime(1_000);

    // Assert
    expect(exit).toHaveBeenCalledWith(0);
  });

  it("should shut down only once when signalled twice", () => {
    // Arrange
    const server = fakeServer();
    const shutdown = shutdownGracefully(server, { exit: vi.fn(), isProduction: true, logger: silentLogger() });

    // Act
    shutdown();
    shutdown();

    // Assert
    expect(server.close).toHaveBeenCalledOnce();
  });
});

function fakeProcess() {
  const exit = vi.fn();
  const proc = Object.assign(new EventEmitter(), { exit });
  return { proc, exit, logger: { error: vi.fn() } };
}

function fakeServer() {
  let onClosed: () => void = () => {};
  return {
    close: vi.fn((callback: () => void) => {
      onClosed = callback;
    }),
    closeIdleConnections: vi.fn(),
    finishClosing: () => onClosed()
  };
}

function silentLogger() {
  return { error: vi.fn() };
}
