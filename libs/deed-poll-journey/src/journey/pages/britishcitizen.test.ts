import { describe, expect, it } from "vitest";
import { DONT_KNOW } from "../citizenship-derivation.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { britishcitizen } from "./britishcitizen.js";

const PAGE = pageForId("britishcitizen");
const FIELD = "britishcitizen_radios_1";

describe("britishcitizen", () => {
  it("should be registered at its slug", () => {
    expect(PAGE.path).toBe("/britishcitizen");
  });

  it('should offer "I don\'t know" (NAT-8)', () => {
    expect(PAGE.fields[0].options?.map((option) => option.value)).toEqual(["Yes", "No", DONT_KNOW]);
  });

  it("should reject an empty submission with an error linking to the radios", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should show the derived section next whatever the answer", () => {
    for (const value of ["Yes", "No", DONT_KNOW]) {
      expect(britishcitizen.next({ [FIELD]: value })).toBe("/citizenshipsection");
    }
  });
});
