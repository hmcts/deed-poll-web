import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { AJCONSENT_DECLARATION, ajconsent } from "./ajconsent.js";

const PAGE = pageForId("ajconsent");
const FIELD = "ajconsent_checkboxes_1";

describe("ajconsent", () => {
  it("should be registered at the spec slug, so a page file can resolve it by id", () => {
    expect(PAGE.path).toBe("/ajconsent");
  });

  it("should offer the captured declaration verbatim as the submitted value", () => {
    expect(ajconsent.fields[0].options?.map((option) => option.value)).toEqual([
      "By ticking this box, I declare that all the information provided is true and documents provided are genuine"
    ]);
  });

  it("should accept the declaration when it is ticked", () => {
    expect(validatePage(PAGE, { [FIELD]: [AJCONSENT_DECLARATION] }).valid).toBe(true);
  });

  it("should refuse an unticked declaration, which is the whole point of the page", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should refuse a value it never offered, so a tampered form cannot fabricate a declaration", () => {
    expect(validatePage(PAGE, { [FIELD]: ["I agree"] }).valid).toBe(false);
  });

  it("should fall back to the court-consideration question for its Back link when there is no trail", () => {
    expect(ajconsent.backLink).toBe("/courtconsideration");
  });

  it("should continue to the email address page", () => {
    expect(ajconsent.next({})).toBe("/submittersemailaddress");
  });
});
