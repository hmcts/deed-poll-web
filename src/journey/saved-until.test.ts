import type { Request, Response } from "express";
import { describe, expect, it } from "vitest";
import { noteExpiry, saveAndReturnView, showSavedUntil } from "./saved-until.js";

describe("saved until", () => {
  it("should state the date the draft expires, with a link to the save and return page", () => {
    const { req, res } = context("en");
    noteExpiry(req, "2027-01-03T10:00:00Z");

    showSavedUntil(req, res);

    expect(res.locals.savedUntil).toBe("Your answers are saved until 3 January 2027.");
    expect(res.locals.saveAndReturn).toEqual({ href: "/save-and-return", text: "Save and come back later" });
  });

  it("should show nothing while there is no draft", () => {
    const { req, res } = context("en");

    showSavedUntil(req, res);

    expect(res.locals.savedUntil).toBeUndefined();
    expect(res.locals.saveAndReturn).toBeUndefined();
  });

  it("should show nothing when the expiry is not a date", () => {
    const { req, res } = context("en");
    noteExpiry(req, "not a date");

    showSavedUntil(req, res);

    expect(res.locals.savedUntil).toBeUndefined();
  });

  it("should tell the save and return page's reader when they come back, and the date", () => {
    const { req, res } = context("en");
    noteExpiry(req, "2027-01-03T10:00:00Z");

    const view = saveAndReturnView(req, res);

    expect(view.savedUntil).toBe("Your answers are saved until 3 January 2027.");
    expect(String(view.comeBack)).toContain("sign in");
  });

  it("should say answers are saved as they go when nothing has been saved yet", () => {
    const { req, res } = context("en");

    const view = saveAndReturnView(req, res);

    expect(String(view.savedUntil)).toContain("first question");
  });
});

function context(locale: string) {
  return { req: {} as Request, res: { locals: { locale } } as unknown as Response };
}
