import type { NextFunction, Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { serviceNavigation } from "./service-navigation.js";

describe("serviceNavigation", () => {
  it.each([
    ["en", "Sign out"],
    ["cy", "Allgofnodi"]
  ])("should offer a signed-in citizen a way to sign out, in %s", (locale, text) => {
    const res = { locals: { locale } } as unknown as Response;

    serviceNavigation()({ session: { citizenSignIn: { citizen: { uid: "u" } } } } as unknown as Request, res, vi.fn() as NextFunction);

    expect(res.locals.serviceNavigation).toEqual([{ action: "/logout", text }]);
  });

  it("should offer nothing to a visitor who is not signed in", () => {
    const res = { locals: { locale: "en" } } as unknown as Response;

    serviceNavigation()({ session: {} } as unknown as Request, res, vi.fn() as NextFunction);

    expect(res.locals.serviceNavigation).toBeUndefined();
  });
});
