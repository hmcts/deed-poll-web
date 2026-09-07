import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { contacttelephonenumber } from "./contacttelephonenumber.js";

const PAGE = pageForId("contacttelephonenumber");
const FIELD = "contacttelephonenumber_number_1";

describe("contacttelephonenumber", () => {
  it("should be registered at the spec slug, so a page file can resolve it by id", () => {
    expect(PAGE.path).toBe("/contacttelephonenumber");
  });

  it("should be a tel field with the GOV.UK autocomplete token, not the captured numeric one (D1)", () => {
    expect(PAGE.fields[0]).toMatchObject({ type: "tel", autocomplete: "tel" });
  });

  it("should keep the captured field name, so the harness sees a fixed field rather than a missing one", () => {
    expect(PAGE.fields[0].name).toBe("contacttelephonenumber_number_1");
  });

  it("should accept the spaces, brackets and leading plus people type into a phone field (D1)", () => {
    for (const number of ["01632 960001", "+44 1632 960001", "(01632) 960001", "01632960001 ext 12"]) {
      expect(validatePage(PAGE, { [FIELD]: number }).valid).toBe(true);
    }
  });

  it("should refuse an empty submission", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should continue to check your answers", () => {
    expect(contacttelephonenumber.next({})).toBe("/check-answers");
  });
});
