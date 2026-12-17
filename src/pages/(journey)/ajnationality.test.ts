import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajnationality.js";

const LEGEND = "Applicant's nationality";

describe("ajnationality page", () => {
  it("should title the page with the same words as the h1, which is the radios legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LEGEND);
    expect(view.fields[0]).toMatchObject({ legend: LEGEND, legendIsPageHeading: true });
  });

  it("should offer the three categories the spec records, plus the D5 escape route", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.text)).toEqual([
      "British citizen",
      "British dependent territories citizen",
      "Commonwealth citizen",
      // The captured page stops at three, which is the defect: an applicant who is none of them cannot
      // answer it truthfully. Pinned here so the option cannot be dropped as "not in the spec".
      "None of these"
    ]);
  });

  it("should send an applicant in none of the categories to an explicit outcome (D5)", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { ajnationality_radios_1: "None of these" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/cannot-use-this-service");
  });

  it("should suggest the answer given before sign-in, then forget it once the page is posted", async () => {
    const { req, res, render } = context();
    Object.assign(req.session, { eligibility: { nationality: "Commonwealth citizen" } });

    await GET(req, res, vi.fn());
    const checked = model(render).fields[0]?.items?.find((item) => item.checked)?.value;
    req.body = { answers: { ajnationality_radios_1: "British citizen" } };
    await POST(req, res, vi.fn());

    expect(checked).toBe("Commonwealth citizen");
    expect(req.session).not.toHaveProperty("eligibility");
  });

  it("should back-link to the marital-status page", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/ajcurrentstatus");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Cenedligrwydd y ceisydd");
    expect(view.fields[0].items?.[0].text).toBe("Dinesydd Prydeinig");
  });

  it("should continue to the naturalisation question, not to an Act section picker", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { ajnationality_radios_1: "British citizen" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/naturalisation");
  });

  it("should show an error summary linking to the radios when nothing is selected", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select the applicant's nationality", href: "#ajnationality_radios_1" }]);
  });

  it("should carry no double spaces in any citizen-facing copy", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    const copy = [view.title, view.fields[0].legend, view.fields[0].hint, ...(view.fields[0].items ?? []).map((item) => item.text)];
    expect(copy.filter((text) => text?.includes("  "))).toEqual([]);
  });
});

describe("ajnationality page on a minor's journey", () => {
  it("should caption the minor's page with the nationality section, as the adult's is", async () => {
    const { req, res, render } = minorContext();

    await GET(req, res, vi.fn());

    expect(model(render).sectionCaption).toBe("Section 4 of 6: Nationality");
  });

  it("should ask the minor's nationality and name no applicant when the journey is a minor's", async () => {
    const { req, res, render } = minorContext();

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("What is the minor's nationality?");
    expect(model(render).fields[0].legend).toBe("What is the minor's nationality?");
    expect(renderedText(render)).not.toMatch(/applicant|you were born|your nationality/i);
  });

  it("should keep the option values the api expects when the copy names the minor", async () => {
    const { req, res, render } = minorContext();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.value)).toEqual([
      "British citizen",
      "British dependent territories citizen",
      "Commonwealth citizen",
      "None of these"
    ]);
  });

  it("should refuse an empty answer with the minor's error when the journey is a minor's", async () => {
    const { req, res, render } = minorContext();

    await POST(req, res, vi.fn());

    expect(model(render).errors[0].text).toBe("Select the minor's nationality");
  });

  it("should keep the adult copy when the journey is an adult's", async () => {
    const { req, res, render } = minorContext({ journeytype_radios_1: "Adult" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe(LEGEND);
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: {}, body: {}, query: {} } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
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
  sectionCaption?: string;
  backLink: string | null;
  errors: { text: string; href: string }[];
  fields: {
    legend?: string;
    legendIsPageHeading: boolean;
    hint?: string;
    items?: { value: string; text: string; checked: boolean }[];
  }[];
}
