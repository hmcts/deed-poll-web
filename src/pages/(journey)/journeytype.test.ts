import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./journeytype.js";
import { GET as getParentsDetails } from "./parentsdetails.js";

const QUESTION = "Are you changing the name of an adult or a minor?";

describe("journeytype page", () => {
  it("should title the page with the same words as the h1, which is the radios legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(QUESTION);
    expect(view.fields[0]).toMatchObject({ legend: QUESTION, legendIsPageHeading: true });
  });

  it("should offer both options with the spec's hints, verbatim", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items).toEqual([
      { value: "Adult", text: "Adult", hint: { text: "An adult is someone 18 years of age or older" }, checked: false },
      { value: "Minor", text: "Minor", hint: { text: "A minor is someone 17 years of age or younger" }, checked: false }
    ]);
  });

  it("should back-link to the GOV.UK guidance page the applicant arrived from", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("https://www.gov.uk/change-name-deed-poll/enrol-a-deed-poll-with-the-courts");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("A ydych yn newid enw oedolyn neu blentyn dan oed?");
    expect(view.fields[0].items?.map((item) => item.text)).toEqual(["Oedolyn", "Plentyn dan oed"]);
  });

  it("should send an adult applicant to the submitter-role question", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Adult" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajyourself");
  });

  it("should send a minor application to the parental-responsibility page", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Minor" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/parentsdetails");
  });

  it("should land a minor application on a page that exists, back-linked to this one", async () => {
    const { req, res, render } = context();
    req.body = { answers: { journeytype_radios_1: "Minor" } };
    await POST(req, res, vi.fn());

    await getParentsDetails(req, res, vi.fn());

    expect(render).toHaveBeenLastCalledWith("parentsdetails", expect.objectContaining({ backLink: "/journeytype" }));
  });

  it("should show an error summary linking to the radios when nothing is selected", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select whether you are changing the name of an adult or a minor", href: "#journeytype_radios_1" }]);
  });

  it("should show the Welsh error message when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await POST(req, res, vi.fn());

    expect(model(render).errors[0].text).toBe("Dewiswch a ydych yn newid enw oedolyn neu blentyn dan oed");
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
