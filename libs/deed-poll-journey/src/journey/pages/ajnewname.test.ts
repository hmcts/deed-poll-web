import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ajnewname } from "./ajnewname.js";

const PAGE = pageForId("ajnewname");
const COMPLETE = { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" };

describe("ajnewname", () => {
  it("should be registered at the spec slug, so a page file can resolve it by id", () => {
    expect(PAGE.path).toBe("/ajnewname");
  });

  it("should ask for the three spec fields in spec order", () => {
    expect(ajnewname.fields.map((field) => field.name)).toEqual(["ajnewname_text_1", "ajnewname_text_2", "ajnewname_text_3"]);
  });

  it("should require forenames and surname but not middle names", () => {
    expect(ajnewname.fields.map((field) => field.required)).toEqual([true, false, true]);
  });

  it("should offer no autocomplete, because a browser would fill the name being changed away from", () => {
    expect(ajnewname.fields.map((field) => field.autocomplete)).toEqual([undefined, undefined, undefined]);
  });

  it("should accept a submission with no middle names", () => {
    expect(validatePage(PAGE, COMPLETE).valid).toBe(true);
  });

  it("should reject an empty submission, linking each error to its own input", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual(["#ajnewname_text_1", "#ajnewname_text_3"]);
  });

  it("should bound each name, so an over-long answer is refused here and not at submission", () => {
    const result = validatePage(PAGE, { ...COMPLETE, ajnewname_text_1: "a".repeat(101) });

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual(["#ajnewname_text_1"]);
  });

  it("should continue to the old name, which every adult branch is asked for next", () => {
    expect(ajnewname.next(COMPLETE)).toBe("/ajoldname");
  });
});
