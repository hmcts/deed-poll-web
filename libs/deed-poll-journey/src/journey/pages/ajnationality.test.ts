import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ajnationality, NATIONALITY_NONE_OF_THESE } from "./ajnationality.js";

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
      "Commonwealth citizen",
      // D5. Not in the captured page, and the reason this list is four rather than three: an applicant
      // in none of the three categories could not answer the captured page truthfully at all.
      "None of these"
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
    const categories = OPTIONS.filter((option) => option.value !== NATIONALITY_NONE_OF_THESE);

    expect(categories).toHaveLength(3);
    for (const option of categories) {
      expect(ajnationality.next({ [FIELD]: option.value })).toBe("/naturalisation");
    }
  });

  it('should send "None of these" to an explicit outcome rather than into a derivation that cannot resolve (D5)', () => {
    expect(ajnationality.next({ [FIELD]: NATIONALITY_NONE_OF_THESE })).toBe("/cannot-use-this-service");
  });
});
