import { pageForId } from "@hmcts/deed-poll-journey";
import { describe, expect, it } from "vitest";
import { COURT_CONSIDERATION_OPTIONS, MINOR_COURT_CONSIDERATION_OPTIONS, optionCopy } from "./court-consideration-options.js";

describe("court-consideration options", () => {
  it("should name every code the page definition offers, in both languages, when the page is rendered or summarised", () => {
    const field = pageForId("courtconsideration").fields.find((candidate) => candidate.name === "courtconsideration_checkboxes_1");
    const codes = field?.options?.map((option) => option.value);

    expect(Object.keys(COURT_CONSIDERATION_OPTIONS.en)).toEqual(codes);
    expect(Object.keys(COURT_CONSIDERATION_OPTIONS.cy)).toEqual(codes);
  });

  it("should override only codes the base copy has when the route is a minor's", () => {
    const codes = Object.keys(COURT_CONSIDERATION_OPTIONS.en);

    expect(Object.keys(MINOR_COURT_CONSIDERATION_OPTIONS.en).every((code) => codes.includes(code))).toBe(true);
    expect(Object.keys(MINOR_COURT_CONSIDERATION_OPTIONS.cy)).toEqual(Object.keys(MINOR_COURT_CONSIDERATION_OPTIONS.en));
  });

  it("should give each code its text as the page's option copy", () => {
    const copy = optionCopy({ Other: "Something else" });

    expect(copy).toEqual({ Other: { text: "Something else" } });
  });
});
