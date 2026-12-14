import type { NextFunction, Request, Response } from "express";
import { afterEach, describe, expect, it, vi } from "vitest";
import { errorHandler } from "./error-handler.js";

describe("errorHandler", () => {
  afterEach(() => {
    vi.unstubAllEnvs();
  });

  it("should render the error page with an error's own client status", () => {
    // Arrange
    const res = fakeResponse();
    const err = Object.assign(new Error("request entity too large"), { status: 413 });

    // Act
    errorHandler(silentLogger())(err, {} as Request, res, vi.fn());

    // Assert
    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.render).toHaveBeenCalledWith("errors/500", expect.anything());
  });

  it("should honour statusCode as well as status", () => {
    // Arrange
    const res = fakeResponse();
    const err = Object.assign(new Error("bad request"), { statusCode: 400 });

    // Act
    errorHandler(silentLogger())(err, {} as Request, res, vi.fn());

    // Assert
    expect(res.status).toHaveBeenCalledWith(400);
  });

  it("should render 500 when an error has no status", () => {
    // Arrange
    const res = fakeResponse();

    // Act
    errorHandler(silentLogger())(new Error("boom"), {} as Request, res, vi.fn());

    // Assert
    expect(res.status).toHaveBeenCalledWith(500);
  });

  it.each([[302], [500], [503], [600], ["413"]])("should render 500 when an error's status is %s", (status) => {
    // Arrange
    const res = fakeResponse();
    const err = Object.assign(new Error("boom"), { status });

    // Act
    errorHandler(silentLogger())(err, {} as Request, res, vi.fn());

    // Assert
    expect(res.status).toHaveBeenCalledWith(500);
  });

  it("should hand off to the next handler and render nothing once headers are sent", () => {
    // Arrange
    const res = fakeResponse({ headersSent: true });
    const next = vi.fn() as NextFunction;
    const err = new Error("late");

    // Act
    errorHandler(silentLogger())(err, {} as Request, res, next);

    // Assert
    expect(next).toHaveBeenCalledWith(err);
    expect(res.render).not.toHaveBeenCalled();
    expect(res.status).not.toHaveBeenCalled();
  });

  it("should show no message or stack in production", () => {
    // Arrange
    vi.stubEnv("NODE_ENV", "production");
    const res = fakeResponse();
    const err = Object.assign(new Error("secret detail"), { status: 413 });

    // Act
    errorHandler(silentLogger())(err, {} as Request, res, vi.fn());

    // Assert
    expect(res.status).toHaveBeenCalledWith(413);
    expect(res.render).toHaveBeenCalledWith("errors/500");
  });

  it("should show the message and stack outside production", () => {
    // Arrange
    vi.stubEnv("NODE_ENV", "development");
    const res = fakeResponse();
    const err = new Error("detail");

    // Act
    errorHandler(silentLogger())(err, {} as Request, res, vi.fn());

    // Assert
    expect(res.render).toHaveBeenCalledWith("errors/500", { error: "detail", stack: err.stack });
  });
});

function fakeResponse({ headersSent = false } = {}): Response {
  const res = { headersSent, render: vi.fn(), status: vi.fn() };
  res.status.mockReturnValue(res);
  return res as unknown as Response;
}

function silentLogger() {
  return { error: vi.fn(), log: vi.fn(), warn: vi.fn() };
}
