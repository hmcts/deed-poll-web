import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./parentstatusatbirth.js";

describe("parentstatusatbirth page", () => {
  it("should title the page with the same words as the h1, which is the radios legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(view.fields[0].legend);
    expect(view.fields[0].legendIsPageHeading).toBe(true);
  });

  it("should frame the question around the applicant's own birth", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].legend).toContain("When you were born");
  });

  it("should explain what settled means and that not knowing is allowed", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const hint = model(render).fields[0].hint ?? "";
    expect(hint).toContain("permission to live in the country permanently");
    expect(hint).toContain("your application can still continue");
  });

  it('should offer "I don\'t know", because most people cannot answer for their parents', async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.text)).toEqual(["Yes", "No", "I don't know"]);
  });

  it("should show the derived section next, even when the answer yields no section", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { parentstatusatbirth_radios_1: "I don't know" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/citizenshipsection");
  });

  it("should show an error summary linking to the radios when nothing is selected", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Select whether either of your parents was a British citizen or settled", href: "#parentstatusatbirth_radios_1" }
    ]);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.text)).toEqual(["Oedd", "Nac oedd", "Nid wyf yn gwybod"]);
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
    hint?: string;
    items?: { value: string; text: string; checked: boolean }[];
  }[];
}
