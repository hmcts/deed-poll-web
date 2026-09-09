import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajcurrentstatus.js";

const LEGEND = "Applicant's legal marital status";
const SINGLE = "Single, never married and never registered in a civil partnership";

describe("ajcurrentstatus page", () => {
  it("should title the page with the same words as the h1, which is the radios legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LEGEND);
    expect(view.fields[0]).toMatchObject({ legend: LEGEND, legendIsPageHeading: true, hint: "Select the applicant's current legal marital status" });
  });

  it("should offer the four statuses, labelled as the spec records them", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.text)).toEqual([
      SINGLE,
      "Married/civil partnership",
      "Widowed",
      "Divorced/civil partnership dissolved"
    ]);
  });

  it("should back-link to the address page", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/applicantsaddress");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Statws priodasol cyfreithiol y ceisydd");
    expect(view.fields[0].items?.[2].text).toBe("Gweddw");
  });

  it("should continue to the shared nationality tail when a status is selected", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { ajcurrentstatus_radios_1: SINGLE } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajnationality");
  });

  it("should show an error summary linking to the radios when nothing is selected", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select the applicant's legal marital status", href: "#ajcurrentstatus_radios_1" }]);
  });

  it("should re-check the applicant's stored answer when the page is revisited", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ajcurrentstatus_radios_1: "Widowed" } };
    await POST(req, res, vi.fn());

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.checked)).toEqual([false, false, true, false]);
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
