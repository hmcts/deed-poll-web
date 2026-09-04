import { describe, expect, it } from "vitest";
import { DONT_KNOW } from "../citizenship-derivation.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { naturalisation } from "./naturalisation.js";

const PAGE = pageForId("naturalisation");
const FIELD = "naturalisation_radios_1";

describe("naturalisation", () => {
  it("should be registered at its slug", () => {
    expect(PAGE.path).toBe("/naturalisation");
  });

  it('should offer "I don\'t know", so an applicant who cannot answer is not blocked (NAT-8)', () => {
    expect(PAGE.fields[0].options?.map((option) => option.value)).toEqual(["Yes", "No", DONT_KNOW]);
  });

  it("should skip straight to the derived section when a certificate is held", () => {
    expect(naturalisation.next({ [FIELD]: "Yes" })).toBe("/citizenshipsection");
  });

  it("should ask where and when the applicant was born when no certificate is held", () => {
    expect(naturalisation.next({ [FIELD]: "No" })).toBe("/placeofbirth");
    expect(naturalisation.next({ [FIELD]: DONT_KNOW })).toBe("/placeofbirth");
  });

  it("should reject an empty submission with an error linking to the radios", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });
});
