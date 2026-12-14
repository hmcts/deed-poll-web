import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./naturalisation.js";

const LEGEND = "Do you have a certificate of naturalisation or registration?";

describe("naturalisation page", () => {
  it("should title the page with the same words as the h1, which is the radios legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LEGEND);
    expect(view.fields[0]).toMatchObject({ legend: LEGEND, legendIsPageHeading: true });
  });

  it("should tell the applicant what the certificate is and that they will need to upload it", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].hint).toContain("Home Office");
    expect(model(render).fields[0].hint).toContain("upload");
  });

  it('should offer "I don\'t know", so an applicant who cannot answer is not blocked', async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.text)).toEqual(["Yes", "No", "I don't know"]);
  });

  it("should skip the birth questions when a certificate is held", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { naturalisation_radios_1: "Yes" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/citizenshipsection");
  });

  it("should ask where the applicant was born when they do not know whether they hold one", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { naturalisation_radios_1: "I don't know" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/placeofbirth");
  });

  it("should show an error summary linking to the radios when nothing is selected", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Select whether you have a certificate of naturalisation or registration", href: "#naturalisation_radios_1" }
    ]);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("A oes gennych dystysgrif brodori neu gofrestru?");
  });
});

describe("naturalisation page on a minor's journey", () => {
  it("should ask whether the minor has a certificate and name no applicant when the journey is a minor's", async () => {
    const { req, res, render } = minorContext();

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Does the minor have a certificate of naturalisation or registration?");
    expect(renderedText(render)).toContain("confirming the minor became a British citizen");
    expect(renderedText(render)).not.toMatch(/applicant|you were born|your nationality/i);
  });

  it("should refuse an empty answer with the minor's error when the journey is a minor's", async () => {
    const { req, res, render } = minorContext();

    await POST(req, res, vi.fn());

    expect(model(render).errors[0].text).toBe("Select whether the minor has a certificate of naturalisation or registration");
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
  errors: { text: string; href: string }[];
  fields: {
    legend?: string;
    legendIsPageHeading: boolean;
    hint?: string;
    items?: { value: string; text: string; checked: boolean }[];
  }[];
}
