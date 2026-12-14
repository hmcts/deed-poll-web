import { describe, expect, it } from "vitest";
import type { Answers, JourneyState } from "./answer-store.js";
import {
  DONT_KNOW,
  deriveCitizenshipSection,
  isSectionElevenCandidate,
  isSectionOneCandidate,
  parseDateParts,
  refreshCitizenshipRecord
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

    expect(result).toMatchObject({ section: null, provenance: "awaiting-caseworker" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["no-date-of-birth"]);
  });

  it("should return section 1 (1) for a UK birth after the Act with a qualifying parent", () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "England", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "Yes" });

    expect(result).toMatchObject({ section: "Section 1 (1)", provenance: "derived" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["place-of-birth", "date-of-birth", "parent-was-british"]);
  });

  it('should be undetermined, not blocked, when the applicant answers "I don\'t know" about a parent', () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "England", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: DONT_KNOW });

    expect(result).toMatchObject({ section: null, provenance: "awaiting-caseworker" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["parent-status-unknown"]);
  });

  it("should return section 11 (1) for a pre-Act UK birth by a British citizen", () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "Scotland", dateofbirth_date_1: IN_1975, britishcitizen_radios_1: "Yes" });

    expect(result).toMatchObject({ section: "Section 11 (1)", provenance: "derived" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["place-of-birth", "date-of-birth", "is-british-citizen"]);
  });

  it("should be undetermined when the applicant does not know whether they are a British citizen", () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "Scotland", dateofbirth_date_1: IN_1975, britishcitizen_radios_1: DONT_KNOW });

    expect(result).toMatchObject({ section: null, provenance: "awaiting-caseworker" });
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

  it('should name the parental answer, not the country, when a UK-born applicant answers "No"', () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "England", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "No" });

    expect(result).toMatchObject({ section: null, provenance: "awaiting-caseworker", category: "uk" });
    // NOT `born-elsewhere`: that reason's copy reads "You were born in England, which is not the UK, a
    // British overseas territory or a Commonwealth country", which is a wrong explanation of a correct
    // answer on the one page whose job is explaining how the answer was reached (NAT-3).
    expect(result.basis.map((reason) => reason.code)).toEqual(["parent-was-not-british"]);
  });

  it('should name the citizenship answer when a pre-Act UK-born applicant answers "No"', () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "Scotland", dateofbirth_date_1: IN_1975, britishcitizen_radios_1: "No" });

    expect(result).toMatchObject({ section: null, provenance: "awaiting-caseworker", category: "uk" });
    expect(result.basis.map((reason) => reason.code)).toEqual(["is-not-british-citizen"]);
  });

  it('should still reach section 37 (1) for a territory birth whose parental answer was "No"', () => {
    // The fall-through the section 1 (1) branch exists for: failing that limb must not stop the later
    // ones being tried.
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "Gibraltar", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "No" });

    expect(result).toMatchObject({ section: "Section 37 (1)", provenance: "derived" });
  });

  it("should use the minor's date of birth when the journey is a Minor one", () => {
    const result = deriveCitizenshipSection({
      journeytype_radios_1: "Minor",
      placeofbirth_select_1: "England",
      minorsdateofbirthandstatus_date_1: IN_1990,
      dateofbirth_date_1: IN_1975,
      parentstatusatbirth_radios_1: "Yes"
    });

    expect(result.section).toBe("Section 1 (1)");
  });

  it("should use dateofbirth_date_1 on an Adult journey even when a minor's date is left over", () => {
    // Answers are kept when a branch is abandoned, so a minor's date can sit beside the adult's.
    const result = deriveCitizenshipSection({
      journeytype_radios_1: "Adult",
      placeofbirth_select_1: "England",
      minorsdateofbirthandstatus_date_1: IN_1990,
      dateofbirth_date_1: IN_1975,
      britishcitizen_radios_1: "Yes",
      parentstatusatbirth_radios_1: "Yes"
    });

    expect(result.section).toBe("Section 11 (1)");
  });

  it("should quote the place and date back, so the explanation names what the applicant told us", () => {
    const result = deriveCitizenshipSection({ placeofbirth_select_1: "Wales", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "Yes" });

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
      expect(["derived", "derived-confirmed", "applicant-asserted", "caseworker-determined", "awaiting-caseworker"]).toContain(
        deriveCitizenshipSection(answered).provenance
      );
    }
  });
});

describe("refreshCitizenshipRecord", () => {
  it("should re-derive a recorded section after the answers behind it change", () => {
    // What a check-answers change link does: the applicant goes back to `/naturalisation` and says yes.
    // Nothing takes them through `/citizenshipsection` again, so without this the summary and the
    // submitted application would both still carry the section derived before the change.
    const state = journeyWith({ placeofbirth_select_1: "England", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "Yes" });
    state.citizenship = { section: "Section 1 (1)", provenance: "derived" };
    state.answers.naturalisation_radios_1 = "Yes";

    refreshCitizenshipRecord(state);

    expect(state.citizenship).toEqual({ section: "Section 6 (1)", provenance: "derived" });
  });

  it("should record the new provenance when a change makes the section undeterminable (NAT-5)", () => {
    const state = journeyWith({ placeofbirth_select_1: "England", dateofbirth_date_1: IN_1990, parentstatusatbirth_radios_1: "Yes" });
    state.citizenship = { section: "Section 1 (1)", provenance: "derived" };
    state.answers.parentstatusatbirth_radios_1 = DONT_KNOW;

    refreshCitizenshipRecord(state);

    expect(state.citizenship).toEqual({ section: null, provenance: "awaiting-caseworker" });
  });

  it("should not create a record for an application whose section nobody has been shown (NAT-2)", () => {
    const state = journeyWith({ naturalisation_radios_1: "Yes" });

    refreshCitizenshipRecord(state);

    expect(state.citizenship).toBeUndefined();
  });

  it("should leave an applicant's own assertion alone rather than overwriting it with a derivation", () => {
    const state = journeyWith({ naturalisation_radios_1: "Yes" });
    state.citizenship = { section: "Section 4 (2)", provenance: "applicant-asserted" };

    refreshCitizenshipRecord(state);

    expect(state.citizenship).toEqual({ section: "Section 4 (2)", provenance: "applicant-asserted" });
  });
});

describe("candidacy tests, which decide which conditional question is asked", () => {
  it("should treat a UK birth on the Act commencement date as a section 1 (1) candidate", () => {
    expect(isSectionOneCandidate({ placeofbirth_select_1: "England", dateofbirth_date_1: { day: "1", month: "1", year: "1983" } })).toBe(true);
  });

  it("should not treat a UK birth the day before commencement as a section 1 (1) candidate", () => {
    expect(isSectionOneCandidate({ placeofbirth_select_1: "England", dateofbirth_date_1: { day: "31", month: "12", year: "1982" } })).toBe(false);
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

function journeyWith(answers: Answers): JourneyState {
  return { answers, visited: [] };
}

describe("parseDateParts", () => {
  it.each([{ part: ["1"] }, { part: { value: "1" } }, { part: true }])("should reject non-scalar numeric date parts (%#)", ({ part }) => {
    expect(parseDateParts({ day: part, month: "3", year: "1982" })).toBeNull();
    expect(parseDateParts({ day: "1", month: part, year: "1982" })).toBeNull();
    expect(parseDateParts({ day: "1", month: "3", year: part })).toBeNull();
  });

  it("should accept numeric date parts as well as strings", () => {
    expect(parseDateParts({ day: 27, month: 3, year: 1982 })).toEqual(new Date(1982, 2, 27));
  });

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
