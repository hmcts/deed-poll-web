import { describe, expect, it, vi } from "vitest";
import { emptyJourney, type JourneyState } from "./answer-store.js";
import { journeyStatus } from "./check-answers.js";
import type { PageDefinition } from "./page-definition.js";
import { nextUnansweredPath } from "./resume.js";

// No page in the registry is all-optional until the court-consideration evidence page lands, so the route walk is
// exercised against a three-page registry: a required page, an optional upload page, then the summary.
vi.mock("./page-registry.js", () => {
  const pages: PageDefinition[] = [
    {
      id: "journeytype",
      path: "/journeytype",
      backLink: null,
      next: () => "/evidence",
      fields: [{ name: "journeytype_radios_1", type: "radios", required: true, options: [{ value: "Adult" }] }]
    },
    {
      id: "evidence",
      path: "/evidence",
      backLink: "/journeytype",
      next: () => "/check-answers",
      fields: [{ name: "evidence_multiupload_1", type: "multiupload", required: false }]
    }
  ];
  return { PAGES: pages, pageForPath: (path: string) => pages.find((page) => page.path === path) };
});

describe("an optional page on the route", () => {
  it("should stop the route at the optional page when the citizen has not reached it", () => {
    const state = journey({ journeytype_radios_1: "Adult" }, ["/journeytype"]);

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/evidence" });
    expect(nextUnansweredPath(state.answers, state.visited)).toBe("/evidence");
  });

  it("should count the optional page answered when it was visited with no files", () => {
    const state = journey({ journeytype_radios_1: "Adult" }, ["/journeytype", "/evidence"]);

    expect(journeyStatus(state)).toEqual({ complete: true, nextPage: null });
    expect(nextUnansweredPath(state.answers, state.visited)).toBe("/check-answers");
  });

  it("should leave a required page unanswered when it was visited with no answer", () => {
    const state = journey({}, ["/journeytype", "/evidence"]);

    expect(journeyStatus(state)).toEqual({ complete: false, nextPage: "/journeytype" });
    expect(nextUnansweredPath(state.answers, state.visited)).toBe("/journeytype");
  });
});

function journey(answers: JourneyState["answers"], visited: string[]): JourneyState {
  return { ...emptyJourney(), answers, visited, uploads: {} };
}
