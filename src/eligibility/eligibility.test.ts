import type { Session } from "express-session";
import { describe, expect, it } from "vitest";
import { clearEligibility, eligibilityNationality, isNationalityOption, mayBeIneligible, NATIONALITY_OPTIONS, recordEligibility } from "./eligibility.js";

describe("the eligibility answer", () => {
  it("should offer exactly /ajnationality's options", () => {
    expect(NATIONALITY_OPTIONS).toEqual(["British citizen", "British dependent territories citizen", "Commonwealth citizen", "None of these"]);
  });

  it("should keep an answer that is one of the options", () => {
    const session = {} as Session;

    recordEligibility(session, "Commonwealth citizen");

    expect(eligibilityNationality(session)).toBe("Commonwealth citizen");
  });

  it("should refuse to record, or read back, anything that is not an option", () => {
    const session = {} as Session;
    recordEligibility(session, "<script>");
    expect(eligibilityNationality(session)).toBeUndefined();

    const planted = { eligibility: { nationality: { toString: () => "British citizen" } } } as unknown as Session;
    expect(eligibilityNationality(planted)).toBeUndefined();
    expect(isNationalityOption(["British citizen"])).toBe(false);
  });

  it("should forget the answer when cleared", () => {
    const session = {} as Session;
    recordEligibility(session, "British citizen");

    clearEligibility(session);

    expect(eligibilityNationality(session)).toBeUndefined();
  });

  it("should treat only None of these as possibly ineligible", () => {
    expect(mayBeIneligible("None of these")).toBe(true);
    expect(mayBeIneligible("British citizen")).toBe(false);
  });
});
