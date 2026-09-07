import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajoldname.js";

const TITLE = "Applicant's old name in full";

describe("ajoldname page", () => {
  it("should render the page title as the heading, with a label on each of the three inputs", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(TITLE);
    expect(view.fields.map((field) => field.label)).toEqual([
      "Applicant's old forenames",
      "Applicant's old middle names (optional)",
      "Applicant's old surname"
    ]);
  });

  it("should let a browser fill in the name the applicant already holds", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields.map((field) => field.autocomplete)).toEqual(["given-name", "additional-name", "family-name"]);
  });

  it("should back-link to the new name, which is asked for first in every adult branch", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/ajnewname");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Hen enw llawn y ceisydd");
    expect(view.fields[2].label).toBe("Hen gyfenw y ceisydd");
  });

  it("should continue to the address once forenames and surname are given", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { ajoldname_text_1: "Ada", ajoldname_text_3: "Byron" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/applicantsaddress");
  });

  it("should show an error summary linking to each unanswered required field", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Enter the applicant's old forenames", href: "#ajoldname_text_1" },
      { text: "Enter the applicant's old surname", href: "#ajoldname_text_3" }
    ]);
  });

  it("should carry no double spaces in any citizen-facing copy", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    const copy = [view.title, ...view.fields.flatMap((field) => [field.label, field.hint])];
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
  fields: { label?: string; hint?: string; autocomplete?: string }[];
}
