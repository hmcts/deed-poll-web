import { describe, expect, it } from "vitest";
import { assertMirroredCopy, assertOverridesBase, withOverride } from "./page-copy.js";

const BASE = {
  title: "Your nationality",
  body: ["First line", "Second line about you"],
  determined: (section: string) => `You: ${section}`,
  fields: { ajnationality_radios_1: { legend: "Your nationality", errorMessage: "Select your nationality", options: { Yes: { text: "Yes" } } } }
};

describe("withOverride", () => {
  it("should replace only the leaves the override names when the override is a partial", () => {
    const merged = withOverride(BASE, { fields: { ajnationality_radios_1: { legend: "The minor's nationality" } } });

    expect(merged.fields.ajnationality_radios_1).toEqual({
      legend: "The minor's nationality",
      errorMessage: "Select your nationality",
      options: { Yes: { text: "Yes" } }
    });
    expect(merged.title).toBe("Your nationality");
  });

  it("should replace an array whole rather than merge it by index when the override holds a list", () => {
    const merged = withOverride(BASE, { body: ["Only line"] });

    expect(merged.body).toEqual(["Only line"]);
  });

  it("should replace a function when the override holds a sentence-builder", () => {
    const merged = withOverride(BASE, { determined: (section: string) => `The minor: ${section}` });

    expect(merged.determined("Section 1 (1)")).toBe("The minor: Section 1 (1)");
  });

  it("should leave the base copy unchanged when an override is laid over it", () => {
    withOverride(BASE, { title: "Changed", fields: { ajnationality_radios_1: { legend: "Changed" } } });

    expect(BASE.title).toBe("Your nationality");
    expect(BASE.fields.ajnationality_radios_1.legend).toBe("Your nationality");
  });
});

describe("assertOverridesBase", () => {
  it("should accept an override whose every path is in the base copy", () => {
    expect(() =>
      assertOverridesBase("ajnationality", BASE, { body: ["x"], fields: { ajnationality_radios_1: { legend: "x", options: { Yes: { text: "x" } } } } })
    ).not.toThrow();
  });

  it("should throw naming the path when an override names a field the base copy does not have", () => {
    expect(() => assertOverridesBase("ajnationality", BASE, { fields: { ajnationality_radio_1: { legend: "x" } } })).toThrow(
      'Page "ajnationality" minor copy overrides paths its copy does not have: fields.ajnationality_radio_1.'
    );
  });

  it("should throw when an override names a key the base copy does not have at the top level", () => {
    expect(() => assertOverridesBase("ajnationality", BASE, { heading: "x" })).toThrow("heading");
  });

  it("should throw when an override nests inside what the base copy holds as a leaf", () => {
    expect(() => assertOverridesBase("ajnationality", BASE, { title: { text: "x" } })).toThrow("title");
  });
});

describe("assertMirroredCopy over an override", () => {
  it("should throw when a minor override's cy does not mirror its en", () => {
    expect(() => assertMirroredCopy("ajnationality (minor)", { en: { title: "x", body: ["a"] }, cy: { title: "x" } })).toThrow(
      'Page "ajnationality (minor)" cy copy does not mirror en. Missing from cy: body.0.'
    );
  });
});
