import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { checkAnswers } from "./check-answers.js";

const PAGE = pageForId("check-answers");

describe("check-answers page definition", () => {
  it("should be registered at the spec slug, so a page file can resolve it by id", () => {
    expect(PAGE.path).toBe("/check-answers");
  });

  it("should ask nothing: what it shows is every answer already given", () => {
    expect(PAGE.fields).toEqual([]);
    expect(validatePage(PAGE, {}).valid).toBe(true);
  });

  it("should send a submitted application to be paid for", () => {
    expect(checkAnswers.next({})).toBe("/pay");
  });

  it("should back-link to the last question of the shared tail", () => {
    expect(PAGE.backLink).toBe("/contacttelephonenumber");
  });
});
