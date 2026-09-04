import { describe, expect, it } from "vitest";
import { DONT_KNOW } from "../citizenship-derivation.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { parentstatusatbirth } from "./parentstatusatbirth.js";

const PAGE = pageForId("parentstatusatbirth");
const FIELD = "parentstatusatbirth_radios_1";

describe("parentstatusatbirth", () => {
  it("should be registered at its slug", () => {
    expect(PAGE.path).toBe("/parentstatusatbirth");
  });

  it('should offer "I don\'t know", which is the honest answer for most people (NAT-8)', () => {
    expect(PAGE.fields[0].options?.map((option) => option.value)).toEqual(["Yes", "No", DONT_KNOW]);
  });

  it("should accept every offered answer, including the one that yields no section", () => {
    for (const value of ["Yes", "No", DONT_KNOW]) {
      expect(validatePage(PAGE, { [FIELD]: value }).valid).toBe(true);
    }
  });

  it("should reject an empty submission with an error linking to the radios", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should show the derived section next whatever the answer", () => {
    for (const value of ["Yes", "No", DONT_KNOW]) {
      expect(parentstatusatbirth.next({ [FIELD]: value })).toBe("/citizenshipsection");
    }
  });
});
