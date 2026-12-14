import type { Session } from "express-session";
import { describe, expect, it } from "vitest";
import { getJourney } from "../answer-store.js";
import { submitPage } from "../engine.js";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { parentsdetails } from "./parentsdetails.js";

const PAGE = pageForId("parentsdetails");
const ADDRESS = { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" };
const COMPLETE = {
  parentsdetails_text_5: "Ada",
  parentsdetails_text_4: "Lovelace",
  parentsdetails_text_2: "Mother",
  parentsdetails_address_1: ADDRESS,
  parentsdetails_radios_1: "No"
};

describe("parentsdetails", () => {
  it("should be registered at the spec slug", () => {
    expect(PAGE.path).toBe("/parentsdetails");
  });

  it("should keep the captured field ids, in rendered order rather than id order", () => {
    expect(parentsdetails.fields.map((field) => field.name)).toEqual([
      "parentsdetails_text_5",
      "parentsdetails_text_6",
      "parentsdetails_text_4",
      "parentsdetails_text_2",
      "parentsdetails_address_1",
      "parentsdetails_radios_1"
    ]);
  });

  it("should require every field except the middle names", () => {
    expect(parentsdetails.fields.map((field) => field.required)).toEqual([true, false, true, true, true, true]);
  });

  it("should carry the names pattern's autocomplete tokens, because the name is the submitter's own", () => {
    expect(parentsdetails.fields.slice(0, 3).map((field) => field.autocomplete)).toEqual(["given-name", "additional-name", "family-name"]);
  });

  it("should accept a complete submission with no middle names", () => {
    expect(validatePage(PAGE, COMPLETE).valid).toBe(true);
  });

  it("should refuse an empty submission, naming every required field", () => {
    const result = validatePage(PAGE, {});

    expect(Object.keys(result.fieldErrors)).toEqual([
      "parentsdetails_text_5",
      "parentsdetails_text_4",
      "parentsdetails_text_2",
      "parentsdetails_address_1",
      "parentsdetails_radios_1"
    ]);
  });

  it("should refuse each text field over 100 characters", () => {
    for (const name of ["parentsdetails_text_5", "parentsdetails_text_6", "parentsdetails_text_4", "parentsdetails_text_2"]) {
      const result = validatePage(PAGE, { ...COMPLETE, [name]: "a".repeat(101) });

      expect(Object.keys(result.fieldErrors)).toEqual([name]);
    }
  });

  it("should refuse an address missing its town", () => {
    const result = validatePage(PAGE, { ...COMPLETE, parentsdetails_address_1: { ...ADDRESS, city: "" } });

    expect(Object.keys(result.fieldErrors)).toEqual(["parentsdetails_address_1"]);
  });

  it("should refuse a UK address with a malformed postcode", () => {
    const result = validatePage(PAGE, { ...COMPLETE, parentsdetails_address_1: { ...ADDRESS, postcode: "XXX" } });

    expect(Object.keys(result.fieldErrors)).toEqual(["parentsdetails_address_1"]);
  });

  it("should refuse an answer to the radios that is not one of its options", () => {
    const result = validatePage(PAGE, { ...COMPLETE, parentsdetails_radios_1: "Maybe" });

    expect(Object.keys(result.fieldErrors)).toEqual(["parentsdetails_radios_1"]);
  });

  it("should continue to the additional parent when there is more than one person with parental responsibility", () => {
    expect(parentsdetails.next({ ...COMPLETE, parentsdetails_radios_1: "Yes" })).toBe("/additionalparentdetails");
  });

  it("should continue to the minor's new name when there is only one", () => {
    expect(parentsdetails.next(COMPLETE)).toBe("/minorsnewname");
  });

  it("should go back to /journeytype", () => {
    expect(parentsdetails.backLink).toBe("/journeytype");
  });

  it("should store a middle name left blank as absent", () => {
    const session = {} as unknown as Session;

    submitPage(PAGE, session, { answers: { ...COMPLETE, parentsdetails_text_6: "" } });

    expect(getJourney(session).answers).not.toHaveProperty("parentsdetails_text_6");
  });
});
