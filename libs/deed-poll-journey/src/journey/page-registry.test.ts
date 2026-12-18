import { describe, expect, it } from "vitest";
import { PAGES, pageForId } from "./page-registry.js";

describe("pageForId", () => {
  it("should throw naming the unknown id, so a typo in a page file fails on the first request", () => {
    expect(() => pageForId("ajnewnaem")).toThrow('Unknown journey page id "ajnewnaem"');
  });

  it("should return the registered page for every id it holds", () => {
    for (const page of PAGES) {
      expect(pageForId(page.id)).toBe(page);
    }
  });

  it("should hold one entry per id, so two pages cannot claim the same id", () => {
    expect(new Set(PAGES.map((page) => page.id)).size).toBe(PAGES.length);
  });

  it("should hold one entry per URL path", () => {
    expect(new Set(PAGES.map((page) => page.path)).size).toBe(PAGES.length);
  });

  it("should hold the consent letter and your details pages between /ajyourself and /ajnewname, in spec order", () => {
    const ids = PAGES.map((page) => page.id);

    expect(ids.slice(0, 5)).toEqual(["journeytype", "ajyourself", "consentlettertolodgeonbehalfofanadult", "legalrepresentative", "ajnewname"]);
  });

  it("should hold the minor's parent, name and marital status, date of birth and consent letter pages after /ajcurrentstatus, in spec order", () => {
    const ids = PAGES.map((page) => page.id);
    const start = ids.indexOf("ajcurrentstatus");

    expect(ids.slice(start, start + 9)).toEqual([
      "ajcurrentstatus",
      "parentsdetails",
      "additionalparentdetails",
      "minorsnewname",
      "minorsoldname",
      "minorsmaritalstatus",
      "minorsdateofbirthandstatus",
      "minorsconsentletter",
      "ajnationality"
    ]);
  });

  it("should hold the minor's declaration after /cannot-use-this-service and the minor's supporting documents after /ajuploadsupportinginfo", () => {
    const ids = PAGES.map((page) => page.id);
    const start = ids.indexOf("cannot-use-this-service");

    expect(ids.slice(start, start + 5)).toEqual([
      "cannot-use-this-service",
      "onbehalfofminordeclaration",
      "ajuploadsupportinginfo",
      "supporting-documents-if-applying-to-change-the-name-of-a-minor",
      "ajuploadsupporting"
    ]);
  });

  it("should hold the court-consideration question and its evidence between the supporting documents and the declaration", () => {
    const ids = PAGES.map((page) => page.id);
    const start = ids.indexOf("ajuploadsupporting");

    expect(ids.slice(start, start + 4)).toEqual(["ajuploadsupporting", "courtconsideration", "courtconsiderationdocuments", "ajconsent"]);
  });
});
