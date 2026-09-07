import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ajoldname } from "./ajoldname.js";

const PAGE = pageForId("ajoldname");
const COMPLETE = { ajoldname_text_1: "Ada", ajoldname_text_3: "Byron" };

describe("ajoldname", () => {
  it("should be registered at the spec slug, so a page file can resolve it by id", () => {
    expect(PAGE.path).toBe("/ajoldname");
  });

  it("should ask for the three spec fields in spec order", () => {
    expect(ajoldname.fields.map((field) => field.name)).toEqual(["ajoldname_text_1", "ajoldname_text_2", "ajoldname_text_3"]);
  });

  it("should require forenames and surname but not middle names", () => {
    expect(ajoldname.fields.map((field) => field.required)).toEqual([true, false, true]);
  });

  it("should carry the names pattern's autocomplete tokens, because this is the name already held", () => {
    expect(ajoldname.fields.map((field) => field.autocomplete)).toEqual(["given-name", "additional-name", "family-name"]);
  });

  it("should accept a submission with no middle names", () => {
    expect(validatePage(PAGE, COMPLETE).valid).toBe(true);
  });

  it("should reject an empty submission, linking each error to its own input", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual(["#ajoldname_text_1", "#ajoldname_text_3"]);
  });

  it("should continue to the address the deed will be posted to", () => {
    expect(ajoldname.next(COMPLETE)).toBe("/applicantsaddress");
  });
});
