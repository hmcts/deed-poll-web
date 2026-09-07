import { describe, expect, it } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { journeytype } from "./journeytype.js";

describe("journeytype", () => {
  it("should be registered, so a page file can resolve it by id", () => {
    expect(pageForId("journeytype").path).toBe("/journeytype");
  });

  it("should offer exactly the two values the spec records", () => {
    expect(journeytype.fields[0].options?.map((option) => option.value)).toEqual(["Adult", "Minor"]);
  });

  it("should route an adult to the submitter-role question", () => {
    expect(journeytype.next({ journeytype_radios_1: "Adult" })).toBe("/ajyourself");
  });

  it("should route a minor to the parental-responsibility page, which has no submitter-role question", () => {
    expect(journeytype.next({ journeytype_radios_1: "Minor" })).toBe("/parentsdetails");
  });

  it("should reject an empty submission, because the whole journey branches on this answer", () => {
    const result = validatePage(journeytype, {});

    expect(result.valid).toBe(false);
    expect(result.errors).toEqual([{ text: expect.any(String), href: "#journeytype_radios_1" }]);
  });

  it("should reject a value that was never offered, so a tampered form cannot pick a branch", () => {
    expect(validatePage(journeytype, { journeytype_radios_1: "Adolescent" }).valid).toBe(false);
  });

  it("should send the back link to the GOV.UK guidance page, the only place the applicant can have come from", () => {
    expect(journeytype.backLink).toBe("https://www.gov.uk/change-name-deed-poll/enrol-a-deed-poll-with-the-courts");
  });
});
