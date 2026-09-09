import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajconsent.js";

const FIELD = "ajconsent_checkboxes_1";
const DECLARATION = "By ticking this box, I declare that all the information provided is true and documents provided are genuine";

describe("ajconsent page", () => {
  it("should title the page with the same words as the h1, which is the checkbox legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Declaration");
    expect(view.fields[0]).toMatchObject({ legend: "Declaration", legendIsPageHeading: true });
  });

  it("should show the declaration verbatim, because it is the legal substance of the deed", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.text)).toEqual([DECLARATION]);
  });

  it("should continue to the email address page once the declaration is ticked", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { [FIELD]: DECLARATION } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/submittersemailaddress");
  });

  it("should show an error summary linking to the checkbox when it is not ticked", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "You must tick the box to declare that the information you have given is true", href: `#${FIELD}` }]);
  });

  it("should render Welsh copy when the locale is cy, keeping the submitted value in English", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Datganiad");
    expect(view.fields[0].items?.[0].value).toBe(DECLARATION);
    expect(view.fields[0].items?.[0].text).toContain("Drwy dicio'r blwch hwn");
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
  errors: { text: string; href: string }[];
  fields: {
    legend?: string;
    legendIsPageHeading: boolean;
    items?: { value: string; text: string }[];
  }[];
}
