import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { legalrepresentative } from "./legalrepresentative.js";

const PAGE = pageForId("legalrepresentative");
const ADDRESS = { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" };
const COMPLETE = {
  legalrepresentative_text_1: "Grace Hopper",
  legalrepresentative_email_1: "rep@example.com",
  legalrepresentative_address_1: ADDRESS
};

describe("legalrepresentative", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/legalrepresentative");
  });

  it("should carry the autocomplete tokens for a name and an email", () => {
    expect(PAGE.fields.map((field) => field.autocomplete)).toEqual(["name", "email", undefined]);
  });

  it("should accept a complete set of details", () => {
    expect(validatePage(PAGE, COMPLETE).valid).toBe(true);
  });

  it("should refuse an empty submission, naming every field", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(Object.keys(result.fieldErrors)).toEqual(["legalrepresentative_text_1", "legalrepresentative_email_1", "legalrepresentative_address_1"]);
  });

  it("should refuse an email over the captured 256 characters", () => {
    const result = validatePage(PAGE, { ...COMPLETE, legalrepresentative_email_1: `${"a".repeat(250)}@example.com` });

    expect(Object.keys(result.fieldErrors)).toEqual(["legalrepresentative_email_1"]);
  });

  it("should refuse a UK address with a malformed postcode", () => {
    const result = validatePage(PAGE, { ...COMPLETE, legalrepresentative_address_1: { ...ADDRESS, postcode: "XXX" } });

    expect(Object.keys(result.fieldErrors)).toEqual(["legalrepresentative_address_1"]);
  });

  it("should go back to /ajyourself by default and lead to the applicant's new name", () => {
    expect(legalrepresentative.backLink).toBe("/ajyourself");
    expect(legalrepresentative.next({})).toBe("/ajnewname");
  });
});
