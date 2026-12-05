import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { noStore } from "./no-store.js";

describe("noStore", () => {
  it.each(["/journeytype", "/check-answers", "/eligibility", "/", "/signed-out"])("should forbid caching %s", (path) => {
    const set = vi.fn();

    noStore()({ path } as Request, { set } as unknown as Response, vi.fn() as NextFunction);

    expect(set).toHaveBeenCalledWith("Cache-Control", "no-store");
  });

  it.each(["/assets/css/index.css", "/health/readiness", "/favicon.ico"])("should leave %s to its own caching", (path) => {
    const set = vi.fn();

    noStore()({ path } as Request, { set } as unknown as Response, vi.fn() as NextFunction);

    expect(set).not.toHaveBeenCalled();
  });
});
