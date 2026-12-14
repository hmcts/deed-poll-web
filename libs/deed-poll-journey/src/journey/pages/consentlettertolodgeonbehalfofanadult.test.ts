import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { consentlettertolodgeonbehalfofanadult } from "./consentlettertolodgeonbehalfofanadult.js";

const PAGE = pageForId("consentlettertolodgeonbehalfofanadult");
const FIELD = "consentlettertolodgeonbehalfofanadult_multiupload_1";

describe("consentlettertolodgeonbehalfofanadult", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/consentlettertolodgeonbehalfofanadult");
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

  it("should go back to /ajyourself and lead to the applicant's representative details", () => {
    expect(consentlettertolodgeonbehalfofanadult.backLink).toBe("/ajyourself");
    expect(consentlettertolodgeonbehalfofanadult.next({})).toBe("/legalrepresentative");
  });
});
