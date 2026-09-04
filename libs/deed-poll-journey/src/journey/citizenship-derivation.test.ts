import { describe, expect, it } from "vitest";
import type { Answers } from "./answer-store.js";
import {
  deriveCitizenshipSection,
  DONT_KNOW,
  isSectionElevenCandidate,
  isSectionOneCandidate,
  parseDateParts
} from "./citizenship-derivation.js";

const IN_1990 = { day: "3", month: "6", year: "1990" };
const IN_1975 = { day: "3", month: "6", year: "1975" };

describe("deriveCitizenshipSection", () => {
  it("should return section 6 (1) for a naturalisation certificate, without asking anything else", () => {
    const result = deriveCitizenshipSection({ naturalisation_radios_1: "Yes" });

    expect(result).toMatchObject({ section: "Section 6 (1)", provenance: "derived" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["naturalisation"]);
  });

  it("should not derive a UK section for someone born in Ukraine", () => {
    // The whole point of the register: substring matching made this applicant UK-born.
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "Ukraine", dateofbirth_date_1: IN_1990 });

    expect(result.category).toBe("elsewhere");
    expect(result.section).toBeNull();
    expect(result.basis.map((reason) => reason.code)).toEqual(["born-elsewhere"]);
  });

  it("should be undetermined without a date of birth, rather than guessing a section", () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "England" });

    expect(result).toMatchObject({ section: null, provenance: "undetermined" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["no-date-of-birth"]);
  });

  it("should return section 1 (1) for a UK birth after the Act with a qualifying parent", () => {
    const result = deriveCitizenshipSection(
      { placeofbirth_select_1: "England", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "Yes" }
    );

    expect(result).toMatchObject({ section: "Section 1 (1)", provenance: "derived" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["place-of-birth", "date-of-birth", "parent-was-british"]);
  });

  it('should be undetermined, not blocked, when the applicant answers "I don\'t know" about a parent', () => {
    const result = deriveCitizenshipSection(
      { placeofbirth_select_1: "England", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: DONT_KNOW }
    );

    expect(result).toMatchObject({ section: null, provenance: "undetermined" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["parent-status-unknown"]);
  });

  it("should return section 11 (1) for a pre-Act UK birth by a British citizen", () => {
    const result = deriveCitizenshipSection(
      { placeofbirth_select_1: "Scotland", dateofbirth_date_1: IN_1975, britishcitizen_radios_1: "Yes" }
    );

    expect(result).toMatchObject({ section: "Section 11 (1)", provenance: "derived" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["place-of-birth", "date-of-birth", "is-british-citizen"]);
  });

  it('should be undetermined when the applicant does not know whether they are a British citizen', () => {
    const result = deriveCitizenshipSection(
      { placeofbirth_select_1: "Scotland", dateofbirth_date_1: IN_1975, britishcitizen_radios_1: DONT_KNOW }
    );

    expect(result).toMatchObject({ section: null, provenance: "undetermined" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["british-citizen-unknown"]);
  });

  it("should fall back to section 37 (1) for a territory birth that meets no earlier limb", () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "Gibraltar", dateofbirth_date_1: IN_1990 });

    expect(result).toMatchObject({ section: "Section 37 (1)", provenance: "derived" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["born-in-territory"]);
  });

  it("should fall back to section 37 (1) for a Commonwealth birth that meets no earlier limb", () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "Jamaica", dateofbirth_date_1: IN_1990 });

    expect(result).toMatchObject({ section: "Section 37 (1)", provenance: "derived" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["born-in-commonwealth"]);
  });

  it("should read the minor's date of birth field in preference to the adult one", () => {
    const result = deriveCitizenshipSection(
      {
        placeofbirth_select_1: "England",
        minorsdateofbirthandstatus_date_1: IN_1990,
        parentstatusatbirth_radios_1: "Yes"
      }
    );

    expect(result.section).toBe("Section 1 (1)");
  });

  it("should quote the place and date back, so the explanation names what the applicant told us", () => {
    const result = deriveCitizenshipSection(
      { placeofbirth_select_1: "Wales", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "Yes" }
    );

    // The place reason must carry ONLY the place: when it carried the date too, the sentence that
    // quotes the country rendered the date instead — a wrong explanation of a correct derivation.
    expect(result.basis[0]).toEqual({ code: "place-of-birth", place: "Wales" });
    expect(result.basis[1]).toEqual({ code: "date-of-birth", date: new Date(1990, 5, 3) });
  });

  it("should record a provenance from the agreed vocabulary in every case", () => {
    const cases: Answers[] = [
      { naturalisation_radios_1: "Yes" },
      {},
      { placeofbirth_select_1: "England", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "Yes" },
      { placeofbirth_select_1: "Ukraine", dateofbirth_date_1: IN_1990 }
    ];

    for (const answered of cases) {
      expect(["derived", "applicant-asserted", "undetermined"]).toContain(deriveCitizenshipSection(answered).provenance);
    }
  });
});

describe("candidacy tests, which decide which conditional question is asked", () => {
  it("should treat a UK birth on the Act commencement date as a section 1 (1) candidate", () => {
    expect(isSectionOneCandidate({ placeofbirth_select_1: "England", dateofbirth_date_1: { day: "1", month: "1", year: "1983" } })).toBe(
      true
    );
  });

  it("should not treat a UK birth the day before commencement as a section 1 (1) candidate", () => {
    expect(
      isSectionOneCandidate({ placeofbirth_select_1: "England", dateofbirth_date_1: { day: "31", month: "12", year: "1982" } })
    ).toBe(false);
  });

  it("should apply the later threshold to a territory or Commonwealth birth", () => {
    const before = { placeofbirth_select_1: "Jamaica", dateofbirth_date_1: { day: "20", month: "5", year: "2002" } };
    const on = { placeofbirth_select_1: "Jamaica", dateofbirth_date_1: { day: "21", month: "5", year: "2002" } };

    expect(isSectionOneCandidate(before)).toBe(false);
    expect(isSectionOneCandidate(on)).toBe(true);
  });

  it("should treat a pre-Act birth in a recognised category as a section 11 (1) candidate", () => {
    expect(isSectionElevenCandidate({ placeofbirth_select_1: "Wales", dateofbirth_date_1: IN_1975 })).toBe(true);
    expect(isSectionElevenCandidate({ placeofbirth_select_1: "Ukraine", dateofbirth_date_1: IN_1975 })).toBe(false);
  });

  it("should be no candidate at all without a usable date of birth", () => {
    expect(isSectionOneCandidate({ placeofbirth_select_1: "England" })).toBe(false);
    expect(isSectionElevenCandidate({ placeofbirth_select_1: "England" })).toBe(false);
  });
});

describe("parseDateParts", () => {
  it("should read a date composite into a Date", () => {
    const date = parseDateParts({ day: "27", month: "3", year: "1982" });

    // Asserted component-wise rather than via toISOString: the Date is local, so an ISO string
    // shifts by a day in a negative-offset timezone and the test would pass or fail by geography.
    expect([date?.getFullYear(), date?.getMonth(), date?.getDate()]).toEqual([1982, 2, 27]);
  });

  it("should reject a date that does not exist, rather than rolling it into the next month", () => {
    expect(parseDateParts({ day: "31", month: "2", year: "1990" })).toBeNull();
  });

  it("should reject an incomplete or non-numeric composite", () => {
    expect(parseDateParts({ day: "27", month: "3" })).toBeNull();
    expect(parseDateParts({ day: "x", month: "3", year: "1982" })).toBeNull();
    expect(parseDateParts({ day: "27", month: "3", year: "82" })).toBeNull();
  });

  it("should reject a value that is not a composite at all", () => {
    expect(parseDateParts(undefined)).toBeNull();
    expect(parseDateParts("1982-03-27")).toBeNull();
    expect(parseDateParts(["27", "3", "1982"])).toBeNull();
  });
});
