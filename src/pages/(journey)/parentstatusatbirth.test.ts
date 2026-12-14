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

describe("parentstatusatbirth page on a minor's journey", () => {
  const MINOR_QUESTION =
    "When the minor was born, was either of their parents a British citizen, or settled in the UK or in the country where the minor was born?";

  it("should ask about the minor's birth and name no applicant when the journey is a minor's (MIN-8)", async () => {
    const { req, res, render } = minorContext();

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe(MINOR_QUESTION);
    expect(renderedText(render)).toContain("your application can still continue");
    expect(renderedText(render)).not.toMatch(/applicant|you were born|your nationality/i);
  });

  it("should refuse an empty answer with the minor's error when the journey is a minor's", async () => {
    const { req, res, render } = minorContext();

    await POST(req, res, vi.fn());

    expect(model(render).errors[0].text).toBe("Select whether either of the minor's parents was a British citizen or settled");
  });

  it("should keep the adult copy when the journey is an adult's", async () => {
    const { req, res, render } = minorContext({ journeytype_radios_1: "Adult" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toContain("When you were born");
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
  errors: { text: string; href: string }[];
  fields: {
    legend?: string;
    legendIsPageHeading: boolean;
    hint?: string;
    items?: { value: string; text: string; checked: boolean }[];
  }[];
}
