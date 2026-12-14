import type { Request } from "express";
import { describe, expect, it } from "vitest";
import { saveSession } from "./save-session.js";

describe("saveSession", () => {
  it("should resolve true when the store saves the session", async () => {
    const req = { session: { save: (callback: (error?: Error) => void) => callback() } } as unknown as Request;

    const result = await saveSession(req);

    expect(result).toBe(true);
  });

  it("should resolve false rather than throw when the store refuses the session", async () => {
    const req = { session: { save: (callback: (error?: Error) => void) => callback(new Error("redis is down")) } } as unknown as Request;

    const result = await saveSession(req);

    expect(result).toBe(false);
  });
});
