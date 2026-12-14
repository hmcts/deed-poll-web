import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./parentsdetails.js";

const ADDRESS = { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" };
const COMPLETE = {
  parentsdetails_text_5: "Ada",
  parentsdetails_text_4: "Lovelace",
  parentsdetails_text_2: "Mother",
  parentsdetails_address_1: ADDRESS,
  parentsdetails_radios_1: "No"
};

describe("parentsdetails page", () => {
  it("should render the page title as the heading, with the captured intro and a label on each field", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Name of person with parental responsibility");
    expect(view.intro).toBe("Enter the name of the person submitting the application.");
    expect(view.fields.map((field) => field.label ?? field.legend)).toEqual([
      "Forenames",
      "Middle names (optional)",
      "Surname",
      "What is your relationship to the minor?",
      "Address",
      "Is there more than one person with parental responsibility?"
    ]);
  });

  it("should hint the middle names and the relationship with the captured copy", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.fields[1].hint).toBe("You must state any middle name or names you have or leave blank if you do not have a middle name");
    expect(view.fields[3].hint).toBe("Specify if you are the minor's mother, father, guardian, or state your legal responsibility");
  });

  it("should render Welsh copy, with the address parts and Yes/No translated", async () => {
    const { req, res, render } = context({}, { locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.fields[4].parts?.[0].label).toBe("Cyfeiriad llinell 1");
    expect(view.fields[5].items?.map((item) => item.text)).toEqual(["Oes", "Nac oes"]);
  });

  it("should back-link to /journeytype", async () => {
    const { req, res, render } = context({ visited: ["/journeytype"], answers: { journeytype_radios_1: "Minor" } });

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/journeytype");
  });

  it("should continue to the minor's new name when there is one person with parental responsibility", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: COMPLETE };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/minorsnewname");
  });

  it("should continue to the additional parent when there is more than one", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { ...COMPLETE, parentsdetails_radios_1: "Yes" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/additionalparentdetails");
  });

  it("should refuse an empty submission, with the specific error for each required field", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Enter your forenames", href: "#parentsdetails_text_5" },
      { text: "Enter your surname", href: "#parentsdetails_text_4" },
      { text: "Enter your relationship to the minor", href: "#parentsdetails_text_2" },
      { text: "Enter your address", href: "#parentsdetails_address_1-address_line_one" },
      { text: "Select whether there is more than one person with parental responsibility", href: "#parentsdetails_radios_1" }
    ]);
  });

  it("should refuse each required field left empty on its own", async () => {
    for (const name of Object.keys(COMPLETE)) {
      const { req, res, render, redirect } = context();
      req.body = { answers: { ...COMPLETE, [name]: undefined } };

      await POST(req, res, vi.fn());

      expect(redirect).not.toHaveBeenCalled();
      expect(model(render).errors).toHaveLength(1);
      expect(model(render).errors[0].href).toContain(name);
    }
  });

  it("should refuse an over-long text answer with its own message", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, parentsdetails_text_2: "a".repeat(101) } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Your relationship to the minor must be 100 characters or fewer", href: "#parentsdetails_text_2" }]);
  });

  it("should name the missing address parts", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, parentsdetails_address_1: { address_line_one: "1 Example Street", country: "United Kingdom" } } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Enter town or city, postcode", href: "#parentsdetails_address_1-address_line_one" }]);
  });

  it("should refuse a UK address whose postcode is not a UK postcode", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, parentsdetails_address_1: { ...ADDRESS, postcode: "XXX" } } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Enter a full UK postcode", href: "#parentsdetails_address_1-address_line_one" }]);
  });

  it("should carry no double spaces in any citizen-facing copy", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    const copy = [view.title, view.intro, ...view.fields.flatMap((field) => [field.label, field.legend, field.hint])];
    expect(copy.filter((text) => text?.includes("  "))).toEqual([]);
  });
});

function context(journey: { visited?: string[]; answers?: Record<string, string> } = {}, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const session = journey.visited ? { deedPollJourney: { answers: { ...journey.answers }, visited: [...journey.visited] } } : {};
  const req = { session, body: {}, query: {} } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface ViewModel {
  title: string;
  intro: string;
  backLink: string | null;
  errors: { text: string; href: string }[];
  fields: {
    label?: string;
    legend?: string;
    hint?: string;
    parts?: { label: string }[];
    items?: { text: string }[];
  }[];
}
