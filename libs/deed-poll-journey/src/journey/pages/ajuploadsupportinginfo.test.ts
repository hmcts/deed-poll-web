import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ajuploadsupportinginfo } from "./ajuploadsupportinginfo.js";

const PAGE = pageForId("ajuploadsupportinginfo");

describe("ajuploadsupportinginfo", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/ajuploadsupportinginfo");
  });

  it("should be a content page with no fields, as the spec records it", () => {
    expect(PAGE.fields).toEqual([]);
    expect(validatePage(PAGE, {}).valid).toBe(true);
  });

  it("should lead to the upload page", () => {
    expect(ajuploadsupportinginfo.next({})).toBe("/ajuploadsupporting");
  });
});
