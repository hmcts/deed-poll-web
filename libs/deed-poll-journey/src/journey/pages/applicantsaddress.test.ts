import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { applicantsaddress } from "./applicantsaddress.js";

const PAGE = pageForId("applicantsaddress");
const FIELD = "applicantsaddress_address_1";
const COMPLETE = { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" };

describe("applicantsaddress", () => {
  it("should be registered at the spec slug, so a page file can resolve it by id", () => {
    expect(PAGE.path).toBe("/applicantsaddress");
  });

  it("should ask one required address composite", () => {
    expect(applicantsaddress.fields).toEqual([{ name: FIELD, type: "address", required: true }]);
  });

  it("should accept a complete UK address", () => {
    expect(validatePage(PAGE, { [FIELD]: COMPLETE }).valid).toBe(true);
  });

  it("should reject an empty submission, anchoring the error at the first part's input", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}-address_line_one`]);
  });

  it("should reject an address with no postcode, since the deed is posted to it", () => {
    const result = validatePage(PAGE, { [FIELD]: { ...COMPLETE, postcode: "" } });

    expect(result.valid).toBe(false);
  });

  it("should reject a postcode that is not a postcode when the country is in the UK", () => {
    const result = validatePage(PAGE, { [FIELD]: { ...COMPLETE, postcode: "not a postcode" } });

    expect(result.valid).toBe(false);
  });

  it("should accept an overseas address, whose postcode this validator cannot check", () => {
    const overseas = { address_line_one: "1 Rue Example", city: "Paris", postcode: "75008", country: "France" };

    expect(validatePage(PAGE, { [FIELD]: overseas }).valid).toBe(true);
  });

  it("should continue to the marital-status question", () => {
    expect(applicantsaddress.next({ [FIELD]: COMPLETE })).toBe("/ajcurrentstatus");
  });
});
