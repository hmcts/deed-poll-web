import type { Session } from "express-session";
import { describe, expect, it } from "vitest";
import { getJourney } from "../answer-store.js";
import { submitPage } from "../engine.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { minorsoldname } from "./minorsoldname.js";

const PAGE = pageForId("minorsoldname");
const COMPLETE = { minorsoldname_text_1: "Augusta", minorsoldname_text_3: "Byron" };

describe("minorsoldname", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/minorsoldname");
  });

  it("should ask for the three spec fields, forenames and surname required", () => {
    expect(minorsoldname.fields.map((field) => [field.name, field.required])).toEqual([
      ["minorsoldname_text_1", true],
      ["minorsoldname_text_2", false],
      ["minorsoldname_text_3", true]
    ]);
  });

  it("should offer no autocomplete, because a browser would fill in the parent's name", () => {
    expect(minorsoldname.fields.map((field) => field.autocomplete)).toEqual([undefined, undefined, undefined]);
  });

  it("should accept a submission with no middle names", () => {
    expect(validatePage(PAGE, COMPLETE).valid).toBe(true);
  });

  it("should refuse an empty submission, linking each error to its own input", () => {
    const result = validatePage(PAGE, {});

    expect(result.errors.map((error) => error.href)).toEqual(["#minorsoldname_text_1", "#minorsoldname_text_3"]);
  });

  it("should refuse each name over 100 characters", () => {
    for (const field of minorsoldname.fields) {
      const result = validatePage(PAGE, { ...COMPLETE, [field.name]: "a".repeat(101) });

      expect(Object.keys(result.fieldErrors)).toEqual([field.name]);
    }
  });

  it("should go back to /minorsnewname by default and continue to /minorsmaritalstatus", () => {
    expect(minorsoldname.backLink).toBe("/minorsnewname");
    expect(minorsoldname.next(COMPLETE)).toBe("/minorsmaritalstatus");
  });

  it("should store a middle name left blank as absent", () => {
    const session = {} as unknown as Session;

    submitPage(PAGE, session, { answers: { ...COMPLETE, minorsoldname_text_2: "" } });

    expect(getJourney(session).answers).not.toHaveProperty("minorsoldname_text_2");
  });
});
