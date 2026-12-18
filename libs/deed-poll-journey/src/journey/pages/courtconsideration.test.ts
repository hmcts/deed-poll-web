import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { courtconsideration } from "./courtconsideration.js";

const PAGE = pageForId("courtconsideration");
const REASONS = "courtconsideration_checkboxes_1";
const TEXT = "courtconsideration_textarea_1";

describe("courtconsideration", () => {
  it("should be registered after the supporting documents and before the declaration", () => {
    const ids = [pageForId("ajuploadsupporting").next({}), PAGE.next({})];

    expect(PAGE.path).toBe("/courtconsideration");
    expect(ids).toEqual(["/courtconsideration", "/ajconsent"]);
  });

  it("should offer the api's codes in its order, with None last and exclusive", () => {
    expect(courtconsideration.fields[0].options).toEqual([
      { value: "NonPublication" },
      { value: "DomesticAbuse" },
      { value: "SeparatedOrEstranged" },
      { value: "DeclarantRequirementsNotMet" },
      { value: "Other" },
      { value: "None", exclusive: true }
    ]);
  });

  it("should bound the text at the api's 1,000 characters when the field is derived", () => {
    expect(PAGE.fields[1]).toMatchObject({ name: TEXT, type: "textarea", maxLength: 1000 });
  });

  it("should accept None on its own with no text", () => {
    expect(validatePage(PAGE, { [REASONS]: ["None"] }).valid).toBe(true);
  });

  it("should accept a reason with text", () => {
    expect(validatePage(PAGE, { [REASONS]: ["NonPublication", "Other"], [TEXT]: "Please do not publish" }).valid).toBe(true);
  });

  it("should refuse nothing ticked", () => {
    expect(validatePage(PAGE, {}).fieldErrors).toHaveProperty(REASONS);
  });

  it("should refuse None with a reason", () => {
    expect(validatePage(PAGE, { [REASONS]: ["None", "DomesticAbuse"], [TEXT]: "x" }).fieldErrors).toHaveProperty(REASONS);
  });

  it("should refuse a value that is not one of the six", () => {
    expect(validatePage(PAGE, { [REASONS]: ["Gazette"] }).fieldErrors).toHaveProperty(REASONS);
  });

  it("should refuse a reason with no text", () => {
    const result = validatePage(PAGE, { [REASONS]: ["DomesticAbuse"] });

    expect(Object.keys(result.fieldErrors)).toEqual([TEXT]);
  });

  it("should accept 1,000 characters whose line breaks are CRLF, and refuse 1,001", () => {
    const fits = `${"a".repeat(498)}\r\n${"b".repeat(501)}`;

    expect(validatePage(PAGE, { [REASONS]: ["Other"], [TEXT]: fits }).valid).toBe(true);
    expect(validatePage(PAGE, { [REASONS]: ["Other"], [TEXT]: `${fits}c` }).fieldErrors).toHaveProperty(TEXT);
  });

  it("should go to the documents page when any reason is ticked, and to the declaration when the answer is None", () => {
    expect(courtconsideration.next({ [REASONS]: ["Other"] })).toBe("/courtconsiderationdocuments");
    expect(courtconsideration.next({ [REASONS]: "NonPublication" })).toBe("/courtconsiderationdocuments");
    expect(courtconsideration.next({ [REASONS]: ["None"] })).toBe("/ajconsent");
  });

  it("should back-link to the supporting documents when there is no trail", () => {
    expect(PAGE.backLink).toBe("/ajuploadsupporting");
  });
});
