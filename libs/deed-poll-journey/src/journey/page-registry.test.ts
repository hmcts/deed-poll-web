import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { Answers } from "./answer-store.js";
import { APPLY_AS_ADULT_PATH, CHECK_ANSWERS_PATH, JOURNEY_START_PATH } from "./journey-paths.js";
import { SECTION_COUNT } from "./page-definition.js";
import { PAGES, pageForId, pageForPath } from "./page-registry.js";
import { NATIONALITY_NONE_OF_THESE } from "./pages/ajnationality.js";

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
});

describe("journey sections", () => {
  const OWN_NAME = "Yes, I am changing my own name";
  const LEGAL_REPRESENTATIVE = "No, I am a legal representative changing a client's name";
  const ON_BEHALF = "No, I am completing this form on behalf of someone else, who is unable to complete the form";
  const ADULT_UK_BORN_1990 = { naturalisation_radios_1: "No", placeofbirth_select_1: "England", dateofbirth_date_1: { day: "3", month: "5", year: "1990" } };
  const MINOR_UK_BORN = { naturalisation_radios_1: "No", placeofbirth_select_1: "England" };

  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-17T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  // Only the answers a `next()` reads: the walk asks which pages a route passes through, not whether it is valid.
  const ROUTES: [string, Answers, string][] = [
    ["own name, naturalised", { journeytype_radios_1: "Adult", ajyourself_radios_1: OWN_NAME, naturalisation_radios_1: "Yes" }, "/citizenshipsection"],
    ["legal representative", { journeytype_radios_1: "Adult", ajyourself_radios_1: LEGAL_REPRESENTATIVE, ...ADULT_UK_BORN_1990 }, "/legalrepresentative"],
    [
      "on behalf of an adult",
      { journeytype_radios_1: "Adult", ajyourself_radios_1: ON_BEHALF, ...ADULT_UK_BORN_1990 },
      "/consentlettertolodgeonbehalfofanadult"
    ],
    ["own name, born in the UK after 1982", { journeytype_radios_1: "Adult", ajyourself_radios_1: OWN_NAME, ...ADULT_UK_BORN_1990 }, "/parentstatusatbirth"],
    [
      "own name, born in the UK before 1983",
      { journeytype_radios_1: "Adult", ajyourself_radios_1: OWN_NAME, ...ADULT_UK_BORN_1990, dateofbirth_date_1: { day: "3", month: "5", year: "1970" } },
      "/britishcitizen"
    ],
    [
      "own name, born elsewhere",
      { journeytype_radios_1: "Adult", ajyourself_radios_1: OWN_NAME, ...ADULT_UK_BORN_1990, placeofbirth_select_1: "Russia" },
      "/cannot-use-this-service"
    ],
    [
      "own name, none of these nationalities",
      { journeytype_radios_1: "Adult", ajyourself_radios_1: OWN_NAME, ajnationality_radios_1: NATIONALITY_NONE_OF_THESE },
      "/cannot-use-this-service"
    ],
    [
      "a minor with one parent",
      {
        journeytype_radios_1: "Minor",
        parentsdetails_radios_1: "No",
        minorsmaritalstatus_radios_1: "No",
        minorsdateofbirthandstatus_date_1: { day: "1", month: "1", year: "2020" },
        ...MINOR_UK_BORN
      },
      "/parentsdetails"
    ],
    [
      "a minor with a second parent",
      {
        journeytype_radios_1: "Minor",
        parentsdetails_radios_1: "Yes",
        minorsmaritalstatus_radios_1: "No",
        minorsdateofbirthandstatus_date_1: { day: "1", month: "1", year: "2020" },
        ...MINOR_UK_BORN
      },
      "/additionalparentdetails"
    ],
    [
      "a minor aged 16, with the consent letter",
      {
        journeytype_radios_1: "Minor",
        parentsdetails_radios_1: "No",
        minorsmaritalstatus_radios_1: "No",
        minorsdateofbirthandstatus_date_1: { day: "1", month: "1", year: "2010" },
        ...MINOR_UK_BORN
      },
      "/minorsconsentletter"
    ]
  ];

  it("should give every registered page except check your answers a section from 1 to SECTION_COUNT", () => {
    const unsectioned = PAGES.filter((page) => page.section === undefined).map((page) => page.id);
    const outOfRange = PAGES.filter((page) => page.section !== undefined && (page.section < 1 || page.section > SECTION_COUNT)).map((page) => page.id);

    expect(unsectioned).toEqual(["check-answers"]);
    expect(outOfRange).toEqual([]);
  });

  it.each(ROUTES)("should never go back a section, and should reach every section, on the %s route", (_route, answers, branchPage) => {
    const route = walk(answers);
    const sections = route.slice(0, -1).map((path) => pageForPath(path)?.section ?? 0);

    expect(route).toContain(branchPage);
    expect(route.at(-1)).toBe(CHECK_ANSWERS_PATH);
    expect(sections).toEqual([...sections].sort((a, b) => a - b));
    expect(new Set(sections)).toEqual(new Set([1, 2, 3, 4, 5, 6]));
  });

  it("should never go back a section on the way to the married minor's exit", () => {
    const route = walk({ journeytype_radios_1: "Minor", parentsdetails_radios_1: "No", minorsmaritalstatus_radios_1: "Yes" });
    const sections = route.slice(0, -1).map((path) => pageForPath(path)?.section ?? 0);

    expect(route.at(-1)).toBe(APPLY_AS_ADULT_PATH);
    expect(sections).toEqual([...sections].sort((a, b) => a - b));
  });

  it("should put every registered page on at least one of the routes walked", () => {
    const walked = new Set(ROUTES.flatMap(([, answers]) => walk(answers)));

    expect(PAGES.filter((page) => !walked.has(page.path)).map((page) => page.id)).toEqual([]);
  });
});

function walk(answers: Answers): string[] {
  const route: string[] = [];
  let path: string | undefined = JOURNEY_START_PATH;
  while (path !== undefined && !route.includes(path)) {
    route.push(path);
    const page = pageForPath(path);
    path = path === CHECK_ANSWERS_PATH ? undefined : page?.next(answers);
  }
  return route;
}
