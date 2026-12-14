import type { Session } from "express-session";
import { describe, expect, it } from "vitest";
import { getJourney } from "../answer-store.js";
import { submitPage } from "../engine.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { minorsnewname } from "./minorsnewname.js";

const PAGE = pageForId("minorsnewname");
const COMPLETE = { minorsnewname_text_1: "Ada", minorsnewname_text_3: "Lovelace" };

describe("minorsnewname", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/minorsnewname");
  });

  it("should ask for the three spec fields, forenames and surname required", () => {
    expect(minorsnewname.fields.map((field) => [field.name, field.required])).toEqual([
      ["minorsnewname_text_1", true],
      ["minorsnewname_text_2", false],
      ["minorsnewname_text_3", true]
    ]);
  });

  it("should offer no autocomplete, because a browser would fill in the parent's name", () => {
    expect(minorsnewname.fields.map((field) => field.autocomplete)).toEqual([undefined, undefined, undefined]);
  });

  it("should accept a submission with no middle names", () => {
    expect(validatePage(PAGE, COMPLETE).valid).toBe(true);
  });

  it("should refuse an empty submission, linking each error to its own input", () => {
    const result = validatePage(PAGE, {});

    expect(result.errors.map((error) => error.href)).toEqual(["#minorsnewname_text_1", "#minorsnewname_text_3"]);
  });

  it("should refuse each name over 100 characters", () => {
    for (const field of minorsnewname.fields) {
      const result = validatePage(PAGE, { ...COMPLETE, [field.name]: "a".repeat(101) });

      expect(Object.keys(result.fieldErrors)).toEqual([field.name]);
    }
  });

  it("should go back to /parentsdetails by default and continue to /minorsoldname", () => {
    expect(minorsnewname.backLink).toBe("/parentsdetails");
    expect(minorsnewname.next(COMPLETE)).toBe("/minorsoldname");
  });

  it("should store a middle name left blank as absent", () => {
    const session = {} as unknown as Session;

    submitPage(PAGE, session, { answers: { ...COMPLETE, minorsnewname_text_2: "" } });

    expect(getJourney(session).answers).not.toHaveProperty("minorsnewname_text_2");
  });
});
