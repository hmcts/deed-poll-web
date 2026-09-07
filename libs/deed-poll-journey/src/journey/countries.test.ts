import { describe, expect, it } from "vitest";
import { categoriseCountry, COUNTRIES, countryOptionCopy, countryOptions, isKnownCountry } from "./countries.js";

describe("categoriseCountry", () => {
  it("should not categorise Ukraine as UK-born, which substring matching did", () => {
    // The ported defect: `'ukraine'.includes('uk')` was true, so a Ukrainian-born applicant was
    // treated as UK-born and derived the wrong statutory section
    // (`citizenship-derivation.service.ts:62`).
    expect(categoriseCountry("Ukraine")).toBe("elsewhere");
  });

  it("should categorise the UK and its constituent countries as uk", () => {
    for (const name of ["United Kingdom", "England", "Scotland", "Wales", "Northern Ireland"]) {
      expect(categoriseCountry(name)).toBe("uk");
    }
  });

  it("should categorise a British overseas territory as territory", () => {
    expect(categoriseCountry("Gibraltar")).toBe("territory");
    expect(categoriseCountry("Falkland Islands")).toBe("territory");
  });

  it("should categorise a Commonwealth member as commonwealth", () => {
    expect(categoriseCountry("Jamaica")).toBe("commonwealth");
    expect(categoriseCountry("New Zealand")).toBe("commonwealth");
  });

  it("should categorise anywhere else as elsewhere, so the applicant reaches an explicit outcome", () => {
    expect(categoriseCountry("Brazil")).toBe("elsewhere");
    expect(categoriseCountry("Japan")).toBe("elsewhere");
  });

  it("should ignore case and surrounding whitespace, because the value survives a stored answer", () => {
    expect(categoriseCountry("  united kingdom ")).toBe("uk");
  });

  it("should treat an unanswered or unrecognised country as elsewhere rather than throwing", () => {
    expect(categoriseCountry(undefined)).toBe("elsewhere");
    expect(categoriseCountry("Atlantis")).toBe("elsewhere");
  });
});

describe("the country register", () => {
  it("should hold a full register, not only the countries the derivation recognises", () => {
    // NAT-7 asserts more than 50 entries; a list of only the recognised categories would leave an
    // applicant born elsewhere unable to say so.
    expect(COUNTRIES.length).toBeGreaterThan(150);
  });

  it("should list every country exactly once", () => {
    expect(new Set(COUNTRIES.map((entry) => entry.name)).size).toBe(COUNTRIES.length);
  });

  it("should read alphabetically, whichever category a country belongs to", () => {
    const names = COUNTRIES.map((entry) => entry.name);
    expect(names).toEqual([...names].sort((a, b) => a.localeCompare(b, "en")));
  });

  it("should offer options whose values are the English names, so a stored answer is stable", () => {
    expect(countryOptions().map((option) => option.value)).toEqual(COUNTRIES.map((entry) => entry.name));
  });

  it("should recognise a name from its own options, so no offered option is rejected as tampered", () => {
    for (const option of countryOptions()) {
      expect(isKnownCountry(option.value)).toBe(true);
    }
  });

  it("should supply option copy with identical keys in both locales, so the two cannot drift", () => {
    expect(Object.keys(countryOptionCopy("cy"))).toEqual(Object.keys(countryOptionCopy("en")));
  });

  it("should give a Welsh name where one differs and fall back to the English name otherwise", () => {
    expect(countryOptionCopy("cy")["United Kingdom"]).toEqual({ text: "Y Deyrnas Unedig" });
    expect(countryOptionCopy("cy").Jamaica).toEqual({ text: "Jamaica" });
    expect(countryOptionCopy("en")["United Kingdom"]).toEqual({ text: "United Kingdom" });
  });
});
