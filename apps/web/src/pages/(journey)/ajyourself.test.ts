import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajyourself.js";

const QUESTION = "Are you applying to change your own name?";
const OWN_NAME = "Yes, I am changing my own name";
const LEGAL_REPRESENTATIVE = "No, I am a legal representative changing a client's name";
const ON_BEHALF = "No, I am completing this form on behalf of someone else, who is unable to complete the form";

describe("ajyourself page", () => {
  it("should title the page with the same words as the h1, which is the radios legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(QUESTION);
    expect(view.fields[0]).toMatchObject({ legend: QUESTION, legendIsPageHeading: true });
  });

  it("should offer the three submitter roles, with a hint only on the on-behalf option", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items).toEqual([
      { value: OWN_NAME, text: OWN_NAME, hint: undefined, checked: false },
      { value: LEGAL_REPRESENTATIVE, text: LEGAL_REPRESENTATIVE, hint: undefined, checked: false },
      {
        value: ON_BEHALF,
        text: ON_BEHALF,
        hint: {
          text: "You will be asked to upload a consent letter on the next page to confirm you have the applicant's consent to make the application"
        },
        checked: false
      }
    ]);
  });

  it("should back-link to the journey-type question when the applicant has no visited trail", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/journeytype");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("A ydych yn gwneud cais i newid eich enw eich hun?");
    expect(view.fields[0].items?.[0].text).toBe("Ydw, rwy'n newid fy enw fy hun");
  });

  it("should send an applicant changing their own name to the name pages", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { ajyourself_radios_1: OWN_NAME } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajnewname");
  });

  it("should send a legal representative to their own details first", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { ajyourself_radios_1: LEGAL_REPRESENTATIVE } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/legalrepresentative");
  });

  it("should send an on-behalf applicant to the consent letter upload first", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { ajyourself_radios_1: ON_BEHALF } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/consentlettertolodgeonbehalfofanadult");
  });

  it("should show an error summary linking to the radios when nothing is selected", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select whether you are applying to change your own name", href: "#ajyourself_radios_1" }]);
  });

  it("should carry no double spaces in any citizen-facing copy", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    const copy = [view.title, view.fields[0].legend, ...(view.fields[0].items ?? []).flatMap((item) => [item.text, item.hint?.text])];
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
    items?: { value: string; text: string; hint?: { text: string }; checked: boolean }[];
  }[];
}
