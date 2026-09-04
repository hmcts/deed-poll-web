import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ajnationality } from "./ajnationality.js";

const PAGE = pageForId("ajnationality");
const FIELD = "ajnationality_radios_1";
const OPTIONS = ajnationality.fields[0].options ?? [];

describe("ajnationality", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/ajnationality");
  });

  it("should offer the three citizenship categories the spec records, verbatim", () => {
    expect(OPTIONS.map((option) => option.value)).toEqual([
      "British citizen",
      "British dependent territories citizen",
      "Commonwealth citizen"
    ]);
  });

  it("should accept every offered category", () => {
    for (const option of OPTIONS) {
      expect(validatePage(PAGE, { [FIELD]: option.value }).valid).toBe(true);
    }
  });

  it("should reject an empty submission with an error linking to the radios", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should lead into the derived-section questions, not the Act section picker (NAT-1)", () => {
    for (const option of OPTIONS) {
      expect(ajnationality.next({ [FIELD]: option.value })).toBe("/naturalisation");
    }
  });
});
