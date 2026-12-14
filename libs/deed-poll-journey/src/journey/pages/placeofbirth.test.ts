import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { placeofbirth } from "./placeofbirth.js";

const PAGE = pageForId("placeofbirth");
const FIELD = "placeofbirth_select_1";

describe("placeofbirth", () => {
  it("should be registered at its slug", () => {
    expect(PAGE.path).toBe("/placeofbirth");
  });

  it("should draw the answer from the managed register rather than free text (NAT-7)", () => {
    expect(PAGE.fields[0].type).toBe("select");
    expect(PAGE.fields[0].options?.length ?? 0).toBeGreaterThan(150);
  });

  it("should accept a country from the register", () => {
    expect(validatePage(PAGE, { [FIELD]: "Gibraltar" }).valid).toBe(true);
  });

  it("should reject a country outside the register, which can only be a tampered or stale form", () => {
    expect(validatePage(PAGE, { [FIELD]: "Atlantis" }).valid).toBe(false);
  });

  it("should reject an empty submission, because the derivation cannot run without a country", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}`]);
  });

  it("should ask for the date of birth next when the journey is an adult's", () => {
    expect(placeofbirth.next({ [FIELD]: "England" })).toBe("/dateofbirth");
  });

  it("should ask the adult for the date of birth even when a minor's date is left over from an abandoned branch", () => {
    const answers = { journeytype_radios_1: "Adult", [FIELD]: "England", minorsdateofbirthandstatus_date_1: { day: "1", month: "6", year: "2015" } };

    expect(placeofbirth.next(answers)).toBe("/dateofbirth");
  });

  it("should skip /dateofbirth and go where the minor's date and place lead when the journey is a minor's", () => {
    const answers = { journeytype_radios_1: "Minor", [FIELD]: "England", minorsdateofbirthandstatus_date_1: { day: "1", month: "6", year: "2015" } };

    expect(placeofbirth.next(answers)).toBe("/parentstatusatbirth");
  });
});
