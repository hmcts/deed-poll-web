import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { supportingDocumentsForMinor } from "./supporting-documents-if-applying-to-change-the-name-of-a-minor.js";

const PAGE = pageForId("supporting-documents-if-applying-to-change-the-name-of-a-minor");

describe("supporting-documents-if-applying-to-change-the-name-of-a-minor", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/supporting-documents-if-applying-to-change-the-name-of-a-minor");
  });

  it("should be a content page with no fields, as the spec records it", () => {
    expect(PAGE.fields).toEqual([]);
    expect(validatePage(PAGE, {}).valid).toBe(true);
  });

  it("should lead to the shared upload page", () => {
    expect(supportingDocumentsForMinor.next({})).toBe("/ajuploadsupporting");
  });

  it("should fall back to the minor's declaration for Back", () => {
    expect(PAGE.backLink).toBe("/onbehalfofminordeclaration");
  });
});
