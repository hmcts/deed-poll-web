import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ajuploadsupporting } from "./ajuploadsupporting.js";

const PAGE = pageForId("ajuploadsupporting");
const FIELD = "ajuploadsupporting_multiupload_1";

describe("ajuploadsupporting", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/ajuploadsupporting");
  });

  it("should be marked as needing a multipart form, derived from the field rather than declared", () => {
    // A form missing its `enctype="multipart/form-data"` posts an empty body with no error at all,
    // so the flag cannot be a thing a page author remembers to set.
    expect(PAGE.hasUpload).toBe(true);
  });

  it("should refuse Continue when the service holds no file", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should accept Continue once a file is held, even though the POST carries no file", () => {
    // Files accumulate across requests, so requiredness is decided from held state and not from
    // this POST. Reading the POST alone reported "select a file" for files already attached.
    expect(validatePage(PAGE, {}, { [FIELD]: 1 }).valid).toBe(true);
  });

  it("should lead to the court-consideration question", () => {
    expect(ajuploadsupporting.next({})).toBe("/courtconsideration");
  });
});
