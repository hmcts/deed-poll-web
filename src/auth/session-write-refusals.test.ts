import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { SessionWriteRefusedError } from "./guarded-session-store.js";
import { sessionWriteRefusals } from "./session-write-refusals.js";

describe("sessionWriteRefusals", () => {
  it("should drop a refused save that arrives after the page was sent", () => {
    const warn = vi.spyOn(console, "warn").mockImplementation(() => {});
    const next = vi.fn() as NextFunction;

    sessionWriteRefusals()(new SessionWriteRefusedError("missing"), {} as Request, { headersSent: true } as Response, next);

    expect(next).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
    warn.mockRestore();
  });

  it("should pass on a refusal before the response, and any other error", () => {
    const next = vi.fn() as NextFunction;
    const refusal = new SessionWriteRefusedError("missing");
    const other = new Error("boom");

    sessionWriteRefusals()(refusal, {} as Request, { headersSent: false } as Response, next);
    sessionWriteRefusals()(other, {} as Request, { headersSent: true } as Response, next);

    expect(next).toHaveBeenNthCalledWith(1, refusal);
    expect(next).toHaveBeenNthCalledWith(2, other);
  });
});
