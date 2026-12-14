import type { Session } from "express-session";
import { describe, expect, it } from "vitest";
import { getJourney } from "../answer-store.js";
import { submitPage } from "../engine.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { ONBEHALFOFMINOR_DECLARATION, onbehalfofminordeclaration } from "./onbehalfofminordeclaration.js";

const PAGE = pageForId("onbehalfofminordeclaration");
const FIELD = "onbehalfofminordeclaration_checkboxes_1";

describe("onbehalfofminordeclaration", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/onbehalfofminordeclaration");
  });

  it("should offer the captured declaration verbatim as the submitted value", () => {
    expect(onbehalfofminordeclaration.fields[0].options?.map((option) => option.value)).toEqual([
      "By ticking this box I/we hereby declare on behalf of the minor that I/we agree to the above statements."
    ]);
  });

  it("should refuse Continue when the declaration is not ticked", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should refuse a value it never offered, so a tampered form cannot fabricate a declaration", () => {
    expect(validatePage(PAGE, { [FIELD]: ["I agree"] }).valid).toBe(false);
  });

  it("should store the ticked declaration as a list, as the other declaration is stored", () => {
    const session = {} as unknown as Session;
    getJourney(session).answers = { journeytype_radios_1: "Minor" };

    const result = submitPage(PAGE, session, { answers: { [FIELD]: ONBEHALFOFMINOR_DECLARATION } });

    expect(result.valid).toBe(true);
    expect(getJourney(session).answers[FIELD]).toEqual([ONBEHALFOFMINOR_DECLARATION]);
  });

  it("should continue to the minor's supporting documents page", () => {
    expect(onbehalfofminordeclaration.next({})).toBe("/supporting-documents-if-applying-to-change-the-name-of-a-minor");
  });

  it("should fall back to the citizenship section for Back, since the spec's /ajnationalityact is not served", () => {
    expect(PAGE.backLink).toBe("/citizenshipsection");
  });
});
