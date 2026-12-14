import { describe, expect, it } from "vitest";
import { APPLY_AS_ADULT_PATH } from "../journey-paths.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { minorsmaritalstatus } from "./minorsmaritalstatus.js";

const PAGE = pageForId("minorsmaritalstatus");

describe("minorsmaritalstatus", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/minorsmaritalstatus");
  });

  it("should ask one required Yes/No question", () => {
    expect(minorsmaritalstatus.fields.map((field) => [field.name, field.type, field.required])).toEqual([["minorsmaritalstatus_radios_1", "radios", true]]);
    expect(minorsmaritalstatus.fields[0].options?.map((option) => option.value)).toEqual(["Yes", "No"]);
  });

  it("should refuse an empty submission with an error on the question", () => {
    const result = validatePage(PAGE, {});

    expect(Object.keys(result.fieldErrors)).toEqual(["minorsmaritalstatus_radios_1"]);
  });

  it("should refuse a value that is not one of the options", () => {
    expect(validatePage(PAGE, { minorsmaritalstatus_radios_1: "Maybe" }).valid).toBe(false);
  });

  it("should send a married minor to the adult-application exit when the answer is Yes", () => {
    expect(minorsmaritalstatus.next({ minorsmaritalstatus_radios_1: "Yes" })).toBe(APPLY_AS_ADULT_PATH);
    expect(APPLY_AS_ADULT_PATH).toBe("/apply-as-an-adult");
  });

  it("should continue to the minor's date of birth when the answer is No", () => {
    expect(minorsmaritalstatus.next({ minorsmaritalstatus_radios_1: "No" })).toBe("/minorsdateofbirthandstatus");
  });

  it("should go back to /minorsoldname", () => {
    expect(minorsmaritalstatus.backLink).toBe("/minorsoldname");
  });
});
