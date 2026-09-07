import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ajyourself } from "./ajyourself.js";

const OPTIONS = ajyourself.fields[0].options ?? [];

describe("ajyourself", () => {
  it("should be registered, so a page file can resolve it by id", () => {
    expect(pageForId("ajyourself").path).toBe("/ajyourself");
  });

  it("should offer the three submitter roles the spec records, verbatim", () => {
    expect(OPTIONS.map((option) => option.value)).toEqual([
      "Yes, I am changing my own name",
      "No, I am a legal representative changing a client's name",
      "No, I am completing this form on behalf of someone else, who is unable to complete the form"
    ]);
  });

  it("should route an applicant changing their own name straight to the name pages", () => {
    expect(ajyourself.next({ ajyourself_radios_1: "Yes, I am changing my own name" })).toBe("/ajnewname");
  });

  it("should route a legal representative to their own details first", () => {
    expect(ajyourself.next({ ajyourself_radios_1: "No, I am a legal representative changing a client's name" })).toBe("/legalrepresentative");
  });

  it("should route an on-behalf applicant to the consent letter upload first", () => {
    const answer = "No, I am completing this form on behalf of someone else, who is unable to complete the form";

    expect(ajyourself.next({ ajyourself_radios_1: answer })).toBe("/consentlettertolodgeonbehalfofanadult");
  });

  it("should reject an empty submission, because the branch decides four later pages", () => {
    const result = validatePage(ajyourself, {});

    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([{ text: expect.any(String), href: "#ajyourself_radios_1" }]);
  });

  it("should accept every offered value, so no option is unreachable", () => {
    for (const option of OPTIONS) {
      expect(validatePage(ajyourself, { ajyourself_radios_1: option.value }).valid).toBe(true);
    }
  });
});
