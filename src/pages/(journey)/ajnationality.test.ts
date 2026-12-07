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

interface ViewModel {
  title: string;
  backLink: string | null;
  errors: { text: string; href: string }[];
  fields: {
    legend?: string;
    legendIsPageHeading: boolean;
    hint?: string;
    items?: { value: string; text: string; checked: boolean }[];
  }[];
}
