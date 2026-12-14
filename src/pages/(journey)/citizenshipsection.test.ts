import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./citizenshipsection.js";

const BORN_IN_ENGLAND_1990 = {
  placeofbirth_select_1: "England",
  dateofbirth_date_1: { day: "3", month: "6", year: "1990" },
  parentstatusatbirth_radios_1: "Yes"
};

describe("citizenshipsection page", () => {
  it("should report the derived section back to the applicant rather than assuming it (NAT-2)", async () => {
    const { req, res, render } = context(BORN_IN_ENGLAND_1990);

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.section).toBe("Section 1 (1)");
    expect(view.summary).toContain("Section 1 (1)");
    expect(view.isUndetermined).toBe(false);
  });

  it("should explain how it worked the section out, quoting what the applicant told us (NAT-3)", async () => {
    const { req, res, render } = context(BORN_IN_ENGLAND_1990);

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.detailsSummary).toBe("How we worked this out");
    expect(view.basis).toEqual([
      "You were born in England.",
      "Your date of birth is 3 June 1990.",
      "When you were born, either of your parents was a British citizen or settled."
    ]);
  });

  it("should record the section and its provenance on the journey, so the record says how it was reached", async () => {
    const { req, res } = context(BORN_IN_ENGLAND_1990);

    await GET(req, res, vi.fn());

    expect(journey(req).citizenship).toEqual({ section: "Section 1 (1)", provenance: "derived" });
  });

  it("should say plainly when no section could be worked out, and that the application continues (NAT-6)", async () => {
    const { req, res, render } = context({ placeofbirth_select_1: "Ukraine", dateofbirth_date_1: { day: "3", month: "6", year: "1990" } });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.section).toBeNull();
    expect(view.isUndetermined).toBe(true);
    expect(view.continueAnyway).toContain("can still continue");
    expect(journey(req).citizenship?.provenance).toBe("awaiting-caseworker");
  });

  // Nothing stores an uploaded file yet (docs/plans/completed/20261213-upload-evidence-gate.md), so the copy must not promise a check.
  it("should not promise that a caseworker will check uploaded evidence, in English or Welsh", async () => {
    const undetermined = { placeofbirth_select_1: "Ukraine", dateofbirth_date_1: { day: "3", month: "6", year: "1990" } };
    const english = context(undetermined);
    const welsh = context(undetermined, { locale: "cy" });

    await GET(english.req, english.res, vi.fn());
    await GET(welsh.req, welsh.res, vi.fn());

    expect(model(english.render).continueAnyway).not.toMatch(/caseworker|upload/i);
    expect(model(welsh.render).continueAnyway).not.toMatch(/gweithiwr achos|uwchlwyth/i);
  });

  it("should let an undetermined application continue to the supporting documents", async () => {
    const { req, res, redirect } = context({ journeytype_radios_1: "Adult" });

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajuploadsupportinginfo");
  });

  it("should render the explanation in Welsh, with Welsh month names", async () => {
    const { req, res, render } = context(BORN_IN_ENGLAND_1990, { locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.detailsSummary).toBe("Sut y gwnaethom weithio hyn allan");
    expect(view.basis[1]).toBe("Eich dyddiad geni yw 3 Mehefin 1990.");
  });
});

describe("citizenshipsection page on a minor's journey", () => {
  const MINOR_BORN_IN_ENGLAND_2015 = {
    minorsdateofbirthandstatus_date_1: { day: "1", month: "6", year: "2015" },
    ajnationality_radios_1: "British citizen",
    naturalisation_radios_1: "No",
    placeofbirth_select_1: "England",
    parentstatusatbirth_radios_1: "Yes"
  };

  it("should derive Section 1 (1) from the minor's date of birth and explain it about the minor", async () => {
    const { req, res, render } = minorContext(MINOR_BORN_IN_ENGLAND_2015);

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("The minor's citizenship under the British Nationality Act 1981");
    expect(view.summary).toBe("Based on your answers, the application will record Section 1 (1) of the British Nationality Act 1981.");
    expect(view.basis).toEqual([
      "The minor was born in England.",
      "The minor's date of birth is 1 June 2015.",
      "When the minor was born, either of their parents was a British citizen or settled."
    ]);
    expect(renderedText(render)).not.toMatch(/applicant|you were born|your nationality/i);
  });

  it("should record the minor's section on POST and continue to the minor's declaration", async () => {
    const { req, res, redirect } = minorContext(MINOR_BORN_IN_ENGLAND_2015);

    await POST(req, res, vi.fn());

    expect(journey(req).citizenship).toEqual({ section: "Section 1 (1)", provenance: "derived" });
    expect(redirect).toHaveBeenCalledWith("/onbehalfofminordeclaration");
  });

  it("should say no section applies to the minor when none could be worked out", async () => {
    const { req, res, render } = minorContext({ ...MINOR_BORN_IN_ENGLAND_2015, placeofbirth_select_1: "France", parentstatusatbirth_radios_1: undefined });

    await GET(req, res, vi.fn());

    expect(model(render).summary).toBe("Based on your answers, we could not work out which section of the British Nationality Act 1981 applies to the minor.");
  });
});

function context(answers: Record<string, unknown> = {}, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { deedPollJourney: { answers, visited: [] } }, body: {}, query: {} } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

function journey(req: Request): { citizenship?: { section: string | null; provenance: string } } {
  return (req.session as unknown as Record<string, never>).deedPollJourney;
}

/** A request on a minor's journey, with `answers` beside the journey type. */
function minorContext(answers: Record<string, unknown> = {}, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: { deedPollJourney: { answers: { journeytype_radios_1: "Minor", ...answers }, visited: [] } },
    body: {},
    query: {}
  } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** Everything the most recent render handed the template, as text, to search for wording that names the wrong person. */
function renderedText(render: ReturnType<typeof vi.fn>): string {
  return JSON.stringify(render.mock.calls.at(-1)?.[1]);
}

interface ViewModel {
  title: string;
  section: string | null;
  summary: string;
  isUndetermined: boolean;
  continueAnyway: string;
  detailsSummary: string;
  basis: string[];
}
