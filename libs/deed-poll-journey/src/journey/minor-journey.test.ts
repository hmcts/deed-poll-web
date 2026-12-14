import { afterEach, describe, expect, it, vi } from "vitest";
import { ageOn, isMinorJourney, isSixteenOrSeventeen, londonToday, MINOR_JOURNEY, minorDateOfBirth } from "./minor-journey.js";

const TODAY = new Date(2026, 11, 14);

describe("isMinorJourney", () => {
  it("should be true when the journey type is Minor", () => {
    expect(isMinorJourney({ journeytype_radios_1: MINOR_JOURNEY })).toBe(true);
  });

  it("should be false when the journey type is Adult or unanswered", () => {
    expect(isMinorJourney({ journeytype_radios_1: "Adult" })).toBe(false);
    expect(isMinorJourney({})).toBe(false);
  });
});

describe("minorDateOfBirth", () => {
  it("should read the minor's date and ignore the adult's", () => {
    expect(minorDateOfBirth({ minorsdateofbirthandstatus_date_1: { day: "3", month: "6", year: "2012" } })).toEqual(new Date(2012, 5, 3));
    expect(minorDateOfBirth({ dateofbirth_date_1: { day: "3", month: "6", year: "1990" } })).toBeNull();
  });
});

describe("ageOn", () => {
  it("should not count a birthday until the day itself", () => {
    expect(ageOn(new Date(2010, 11, 15), TODAY)).toBe(15);
  });

  it("should count a birthday on the day", () => {
    expect(ageOn(new Date(2010, 11, 14), TODAY)).toBe(16);
  });

  it("should count a birthday that has passed", () => {
    expect(ageOn(new Date(2010, 11, 13), TODAY)).toBe(16);
  });

  it("should reach a 29 February birthday on 1 March when the year is not a leap year", () => {
    const leapling = new Date(2008, 1, 29);

    expect(ageOn(leapling, new Date(2026, 1, 28))).toBe(17);
    expect(ageOn(leapling, new Date(2026, 2, 1))).toBe(18);
  });

  it("should ignore the time of day on today", () => {
    expect(ageOn(new Date(2010, 11, 14), new Date(2026, 11, 14, 0, 0, 1))).toBe(16);
  });
});

describe("isSixteenOrSeventeen", () => {
  const born = (year: number) => ({ minorsdateofbirthandstatus_date_1: { day: "14", month: "12", year: String(year) } });

  it("should be true when the minor is 16 or 17", () => {
    expect(isSixteenOrSeventeen(born(2010), TODAY)).toBe(true);
    expect(isSixteenOrSeventeen(born(2009), TODAY)).toBe(true);
  });

  it("should be false when the minor is 15 or 18", () => {
    expect(isSixteenOrSeventeen(born(2011), TODAY)).toBe(false);
    expect(isSixteenOrSeventeen(born(2008), TODAY)).toBe(false);
  });

  it("should be false when there is no usable date of birth", () => {
    expect(isSixteenOrSeventeen({}, TODAY)).toBe(false);
  });
});

describe("londonToday", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("should take the London date rather than the UTC one just after midnight in summer", () => {
    // 23:30 UTC on 14 July is 00:30 BST on 15 July.
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-07-14T23:30:00Z"));

    expect(londonToday()).toEqual(new Date(2026, 6, 15));
    expect(isSixteenOrSeventeen({ minorsdateofbirthandstatus_date_1: { day: "15", month: "7", year: "2010" } }, londonToday())).toBe(true);
  });

  it("should match the UTC date in winter", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T23:30:00Z"));

    expect(londonToday()).toEqual(new Date(2026, 11, 14));
  });
});
