import type { Request, Response } from "express";
import { describe, expect, it } from "vitest";
import { isSaveAndSignOut, noteExpiry, showSavedUntil } from "./saved-until.js";

describe("saved until", () => {
  it("should state the date the draft expires, with a button to save and sign out", () => {
    const { req, res } = context("en");
    noteExpiry(req, "2027-01-03T10:00:00Z");

    showSavedUntil(req, res);

    expect(res.locals.savedUntil).toBe("Your answers are saved until 3 January 2027.");
    expect(res.locals.saveAndSignOut).toEqual({ name: "_action", value: "save-and-sign-out", text: "Save and sign out" });
  });

  it("should show nothing while there is no draft", () => {
    const { req, res } = context("en");

    showSavedUntil(req, res);

    expect(res.locals.savedUntil).toBeUndefined();
    expect(res.locals.saveAndSignOut).toBeUndefined();
  });

  it("should show nothing when the expiry is not a date", () => {
    const { req, res } = context("en");
    noteExpiry(req, "not a date");

    showSavedUntil(req, res);

    expect(res.locals.savedUntil).toBeUndefined();
  });
});

describe("isSaveAndSignOut", () => {
  it.each([
    [{ _action: "save-and-sign-out" }, true],
    [{ _action: "something-else" }, false],
    [{}, false],
    [undefined, false]
  ])("should read %j as save and sign out: %s", (body, expected) => {
    expect(isSaveAndSignOut({ body } as Request)).toBe(expected);
  });
});

function context(locale: string) {
  return { req: {} as Request, res: { locals: { locale } } as unknown as Response };
}
