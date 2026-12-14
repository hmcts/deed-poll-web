import { EventEmitter } from "node:events";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { installProcessHandlers, shutdownGracefully } from "./server-lifecycle.js";

describe("installProcessHandlers", () => {
  it("should flush telemetry and then exit non-zero on an unhandled rejection", async () => {
    // Arrange
    const { proc, exit, logger, flush, order } = fakeProcess();
    installProcessHandlers({ flush, logger }, proc);

    // Act
    proc.emit("unhandledRejection", new TypeError("boom"));
    await vi.waitFor(() => expect(exit).toHaveBeenCalled());

    // Assert
    expect(order).toEqual(["flush", "exit"]);
    expect(exit).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalledWith("Unhandled promise rejection; exiting. TypeError: boom");
  });

  it("should flush telemetry and then exit non-zero on an uncaught exception", async () => {
    // Arrange
    const { proc, exit, logger, flush, order } = fakeProcess();
    installProcessHandlers({ flush, logger }, proc);

    // Act
    proc.emit("uncaughtException", new RangeError("bang"));
    await vi.waitFor(() => expect(exit).toHaveBeenCalled());

    // Assert
    expect(order).toEqual(["flush", "exit"]);
    expect(exit).toHaveBeenCalledWith(1);
    expect(logger.error).toHaveBeenCalledWith("Uncaught exception; exiting. RangeError: bang");
  });

  it("should still exit when the flush fails", async () => {
    // Arrange
    const { proc, exit, logger } = fakeProcess();
    installProcessHandlers({ flush: () => Promise.reject(new Error("ingestion down")), logger }, proc);

    // Act
    proc.emit("uncaughtException", new Error("bang"));

    // Assert
    await vi.waitFor(() => expect(exit).toHaveBeenCalledWith(1));
  });

  it("should exit by the two second deadline when the flush hangs", async () => {
    // Arrange
    vi.useFakeTimers();
    const { proc, exit, logger } = fakeProcess();
    installProcessHandlers({ flush: () => new Promise<void>(() => {}), logger }, proc);

    // Act
    proc.emit("uncaughtException", new Error("bang"));
    await vi.advanceTimersByTimeAsync(1_999);
    const exitedEarly = exit.mock.calls.length > 0;
    await vi.advanceTimersByTimeAsync(1);

    // Assert
    expect(exitedEarly).toBe(false);
    expect(exit).toHaveBeenCalledWith(1);
    vi.useRealTimers();
  });

  it("should handle only the first fault while it is exiting", async () => {
    // Arrange
    const { proc, exit, logger, flush } = fakeProcess();
    installProcessHandlers({ flush, logger }, proc);

    // Act
    proc.emit("uncaughtException", new Error("first"));
    proc.emit("unhandledRejection", new Error("second"));
    await vi.waitFor(() => expect(exit).toHaveBeenCalled());

    // Assert
    expect(flush).toHaveBeenCalledOnce();
    expect(logger.error).toHaveBeenCalledOnce();
  });

  it("should log neither the stack nor the value of a fault", () => {
    // Arrange
    const error = new Error("failed");
    error.stack = "Error: failed\n    at citizen@example.com";
    const first = fakeProcess();
    const second = fakeProcess();
    installProcessHandlers({ flush: first.flush, logger: first.logger }, first.proc);
    installProcessHandlers({ flush: second.flush, logger: second.logger }, second.proc);

    // Act
    first.proc.emit("uncaughtException", error);
    second.proc.emit("unhandledRejection", { email: "citizen@example.com" });

    // Assert
    const logged = JSON.stringify([...first.logger.error.mock.calls, ...second.logger.error.mock.calls]);
    expect(logged).not.toContain("citizen@example.com");
    expect(second.logger.error).toHaveBeenCalledWith("Unhandled promise rejection; exiting. non-error value of type object");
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
  const order: string[] = [];
  const exit = vi.fn(() => {
    order.push("exit");
  });
  const flush = vi.fn(async () => {
    order.push("flush");
  });
  const proc = Object.assign(new EventEmitter(), { exit });
  return { proc, exit, flush, order, logger: { error: vi.fn() } };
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
