import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { isOptionalPage, validatePage } from "../page-validation.js";
import { courtconsiderationdocuments } from "./courtconsiderationdocuments.js";

const PAGE = pageForId("courtconsiderationdocuments");
const FIELD = "courtconsiderationdocuments_multiupload_1";

describe("courtconsiderationdocuments", () => {
  it("should be registered at its own slug and marked as needing a multipart form", () => {
    expect(PAGE.path).toBe("/courtconsiderationdocuments");
    expect(PAGE.hasUpload).toBe(true);
  });

  it("should accept Continue when no file is held, because the evidence is optional", () => {
    expect(validatePage(PAGE, {}).valid).toBe(true);
    expect(isOptionalPage(PAGE, {})).toBe(true);
  });

  it("should accept Continue when files are held", () => {
    expect(validatePage(PAGE, {}, { [FIELD]: 2 }).valid).toBe(true);
  });

  it("should go back to /courtconsideration and lead to /ajconsent", () => {
    expect(courtconsiderationdocuments.backLink).toBe("/courtconsideration");
    expect(courtconsiderationdocuments.next({})).toBe("/ajconsent");
  });
});
