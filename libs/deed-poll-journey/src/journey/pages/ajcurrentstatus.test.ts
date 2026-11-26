import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ajcurrentstatus } from "./ajcurrentstatus.js";

const PAGE = pageForId("ajcurrentstatus");
const FIELD = "ajcurrentstatus_radios_1";
const OPTIONS = ajcurrentstatus.fields[0].options ?? [];

describe("ajcurrentstatus", () => {
  it("should be registered at the spec slug, so a page file can resolve it by id", () => {
    expect(PAGE.path).toBe("/ajcurrentstatus");
  });

  it("should offer the four statuses the spec records, verbatim", () => {
    expect(OPTIONS.map((option) => option.value)).toEqual([
      "Single, never married and never registered in a civil partnership",
      "Married/civil partnership",
      "Widowed",
      "Divorced/civil partnership dissolved"
    ]);
  });

  it("should accept every offered value, so no option is unreachable", () => {
    for (const option of OPTIONS) {
      expect(validatePage(PAGE, { [FIELD]: option.value }).valid).toBe(true);
    }
  });

  it("should reject a status it never offered, which can only be a tampered or stale form", () => {
    expect(validatePage(PAGE, { [FIELD]: "Separated" }).valid).toBe(false);
  });

  it("should reject an empty submission, because the status decides which documents are needed", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should continue to the shared nationality tail whatever the status", () => {
    for (const option of OPTIONS) {
      expect(ajcurrentstatus.next({ [FIELD]: option.value })).toBe("/ajnationality");
    }
  });
});
