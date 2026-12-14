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

interface ViewModel {
  title: string;
  section: string | null;
  summary: string;
  isUndetermined: boolean;
  continueAnyway: string;
  detailsSummary: string;
  basis: string[];
}
