import type { Session } from "express-session";
import { describe, expect, it } from "vitest";
import { getJourney } from "../answer-store.js";
import { submitPage } from "../engine.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { additionalparentdetails } from "./additionalparentdetails.js";

const PAGE = pageForId("additionalparentdetails");
const COMPLETE = { additionalparentdetails_text_1: "Charles", additionalparentdetails_text_3: "Babbage", additionalparentdetails_text_4: "Father" };

describe("additionalparentdetails", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/additionalparentdetails");
  });

  it("should ask for the four spec fields, and no address", () => {
    expect(additionalparentdetails.fields.map((field) => [field.name, field.type])).toEqual([
      ["additionalparentdetails_text_1", "text"],
      ["additionalparentdetails_text_2", "text"],
      ["additionalparentdetails_text_3", "text"],
      ["additionalparentdetails_text_4", "text"]
    ]);
  });

  it("should accept a submission with no middle names", () => {
    expect(validatePage(PAGE, COMPLETE).valid).toBe(true);
  });

  it("should refuse an empty submission, naming each required field", () => {
    const result = validatePage(PAGE, {});

    expect(Object.keys(result.fieldErrors)).toEqual(["additionalparentdetails_text_1", "additionalparentdetails_text_3", "additionalparentdetails_text_4"]);
  });

  it("should refuse each text field over 100 characters", () => {
    for (const field of additionalparentdetails.fields) {
      const result = validatePage(PAGE, { ...COMPLETE, [field.name]: "a".repeat(101) });

      expect(Object.keys(result.fieldErrors)).toEqual([field.name]);
    }
  });

  it("should go back to /parentsdetails and continue to the minor's new name", () => {
    expect(additionalparentdetails.backLink).toBe("/parentsdetails");
    expect(additionalparentdetails.next(COMPLETE)).toBe("/minorsnewname");
  });

  it("should store a middle name left blank as absent", () => {
    const session = {} as unknown as Session;

    submitPage(PAGE, session, { answers: { ...COMPLETE, additionalparentdetails_text_2: "" } });

    expect(getJourney(session).answers).not.toHaveProperty("additionalparentdetails_text_2");
  });
});
