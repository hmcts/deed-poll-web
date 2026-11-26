import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { submittersemailaddress } from "./submittersemailaddress.js";

const PAGE = pageForId("submittersemailaddress");
const FIELD = "submittersemailaddress_email_1";

describe("submittersemailaddress", () => {
  it("should be registered at the spec slug, so a page file can resolve it by id", () => {
    expect(PAGE.path).toBe("/submittersemailaddress");
  });

  it("should carry the autocomplete token the GOV.UK email pattern asks for", () => {
    expect(PAGE.fields[0]).toMatchObject({ type: "email", autocomplete: "email" });
  });

  it("should accept a plausible email address", () => {
    expect(validatePage(PAGE, { [FIELD]: "applicant@example.com" }).valid).toBe(true);
  });

  it("should refuse an address with no domain, rather than mailing nowhere", () => {
    const result = validatePage(PAGE, { [FIELD]: "applicant@example" });

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should refuse an empty submission", () => {
    expect(validatePage(PAGE, {}).valid).toBe(false);
  });

  it("should bound the address at the captured 256 characters", () => {
    const local = "a".repeat(250);

    expect(validatePage(PAGE, { [FIELD]: `${local}@example.com` }).valid).toBe(false);
  });

  it("should continue to the contact number page", () => {
    expect(submittersemailaddress.next({})).toBe("/contacttelephonenumber");
  });
});
