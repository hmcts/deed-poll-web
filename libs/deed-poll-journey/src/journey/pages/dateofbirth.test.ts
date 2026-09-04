import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { dateofbirth } from "./dateofbirth.js";

const PAGE = pageForId("dateofbirth");
const FIELD = "dateofbirth_date_1";
const PLACE = "placeofbirth_select_1";

describe("dateofbirth", () => {
  it("should be registered at its slug", () => {
    expect(PAGE.path).toBe("/dateofbirth");
  });

  it("should accept a real date in the past", () => {
    expect(validatePage(PAGE, { [FIELD]: { day: "27", month: "3", year: "1982" } }).valid).toBe(true);
  });

  it("should reject a date that does not exist, rather than accepting day 99", () => {
    expect(validatePage(PAGE, { [FIELD]: { day: "31", month: "2", year: "1990" } }).valid).toBe(false);
  });

  it("should reject a date of birth in the future", () => {
    const nextYear = String(new Date().getFullYear() + 1);

    expect(validatePage(PAGE, { [FIELD]: { day: "1", month: "1", year: nextYear } }).valid).toBe(false);
  });

  it("should link an error to the day input, which is where focus must land", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}-day`]);
  });

  it("should ask about a parent only of a section 1 (1) candidate (MIN-8)", () => {
    const answers = { [PLACE]: "England", [FIELD]: { day: "3", month: "6", year: "1990" } };

    expect(dateofbirth.next(answers)).toBe("/parentstatusatbirth");
  });

  it("should ask about British citizenship only of a section 11 (1) candidate", () => {
    const answers = { [PLACE]: "England", [FIELD]: { day: "3", month: "6", year: "1975" } };

    expect(dateofbirth.next(answers)).toBe("/britishcitizen");
  });

  it("should send an applicant born outside every recognised category to an explicit outcome (MIN-9)", () => {
    const answers = { [PLACE]: "Ukraine", [FIELD]: { day: "3", month: "6", year: "1990" } };

    expect(dateofbirth.next(answers)).toBe("/cannot-use-this-service");
  });

  it("should go straight to the derived section when neither conditional question can change it", () => {
    // Born in a territory before the 2002 threshold but after the 1982 cutoff: no limb turns on a
    // further question, so asking one would be a question that cannot matter.
    const answers = { [PLACE]: "Gibraltar", [FIELD]: { day: "3", month: "6", year: "1990" } };

    expect(dateofbirth.next(answers)).toBe("/citizenshipsection");
  });
});
