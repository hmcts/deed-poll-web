import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./minorsmaritalstatus.js";

const LEGEND = "Minor's marital status";

describe("minorsmaritalstatus page", () => {
  it("should title the page with the same words as the h1, which is the radios legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LEGEND);
    expect(view.fields[0]).toMatchObject({
      legend: LEGEND,
      legendIsPageHeading: true,
      hint: "Is the minor currently married or in a civil partnership, or have they ever been married or in a civil partnership?"
    });
  });

  it("should offer Yes and No, with the adult-application hint only on Yes", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => [item.text, item.hint?.text])).toEqual([
      ["Yes", "You will be directed to complete an adult application"],
      ["No", undefined]
    ]);
  });

  it("should back-link to /minorsoldname", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/minorsoldname");
  });

  it("should render the Welsh page, mirroring the English structure", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.text)).toEqual(["Oes", "Nac oes"]);
  });

  it("should send a married minor to the adult-application exit when Yes is selected", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { minorsmaritalstatus_radios_1: "Yes" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/apply-as-an-adult");
  });

  it("should continue to the minor's date of birth when No is selected", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { minorsmaritalstatus_radios_1: "No" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/minorsdateofbirthandstatus");
  });

  it("should show an error summary linking to the radios when nothing is selected", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Select whether the minor is or has been married or in a civil partnership", href: "#minorsmaritalstatus_radios_1" }
    ]);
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
    items?: { value: string; text: string; hint?: { text: string }; checked: boolean }[];
  }[];
}
