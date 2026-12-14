import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { minorsconsentletter } from "./minorsconsentletter.js";

const PAGE = pageForId("minorsconsentletter");
const FIELD = "minorsconsentletter_multiupload_1";

describe("minorsconsentletter", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/minorsconsentletter");
  });

  it("should be marked as needing a multipart form", () => {
    expect(PAGE.hasUpload).toBe(true);
  });

  it("should refuse Continue when the service holds no consent letter", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should accept Continue once a file is held, even though the POST carries no file", () => {
    expect(validatePage(PAGE, {}, { [FIELD]: 1 }).valid).toBe(true);
  });

  it("should go back to /minorsdateofbirthandstatus and lead to /ajnationality", () => {
    expect(minorsconsentletter.backLink).toBe("/minorsdateofbirthandstatus");
    expect(minorsconsentletter.next({})).toBe("/ajnationality");
  });
});
