import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { pageForId } from "../page-registry.js";
import { validatePage } from "../page-validation.js";
import { minorsdateofbirthandstatus } from "./minorsdateofbirthandstatus.js";

const PAGE = pageForId("minorsdateofbirthandstatus");
const FIELD = "minorsdateofbirthandstatus_date_1";

describe("minorsdateofbirthandstatus", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should be registered at the spec slug with one date field", () => {
    expect(PAGE.path).toBe("/minorsdateofbirthandstatus");
    expect(PAGE.fields.map((field) => field.name)).toEqual([FIELD]);
  });

  it("should go back to /minorsmaritalstatus", () => {
    expect(minorsdateofbirthandstatus.backLink).toBe("/minorsmaritalstatus");
  });

  it("should refuse Continue when no date is entered", () => {
    const result = validatePage(PAGE, {});

    expect(result.valid).toBe(false);
    expect(result.errors.map((error) => error.href)).toEqual([`#${FIELD}-day`]);
  });

  it("should refuse a date that does not exist", () => {
    expect(validatePage(PAGE, { [FIELD]: { day: "31", month: "2", year: "2015" } }).valid).toBe(false);
  });

  it("should refuse a date of birth in the future", () => {
    expect(validatePage(PAGE, { [FIELD]: { day: "1", month: "1", year: "2027" } }).valid).toBe(false);
  });

  it("should refuse a minor whose 18th birthday is today", () => {
    expect(validatePage(PAGE, { [FIELD]: { day: "14", month: "12", year: "2008" } }).valid).toBe(false);
  });

  it("should accept a minor who turns 18 tomorrow", () => {
    expect(validatePage(PAGE, { [FIELD]: { day: "15", month: "12", year: "2008" } }).valid).toBe(true);
  });

  it.each([
    { age: "16", year: "2010", destination: "/minorsconsentletter" },
    { age: "17", year: "2009", destination: "/minorsconsentletter" },
    { age: "15", year: "2011", destination: "/ajnationality" }
  ])("should continue to $destination when the minor is $age today", ({ year, destination }) => {
    expect(minorsdateofbirthandstatus.next({ [FIELD]: { day: "1", month: "6", year } })).toBe(destination);
  });
});
