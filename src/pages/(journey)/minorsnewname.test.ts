import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./minorsnewname.js";

const ADDRESS = { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" };
const PARENT = {
  journeytype_radios_1: "Minor",
  parentsdetails_text_5: "Ada",
  parentsdetails_text_4: "Lovelace",
  parentsdetails_text_2: "Mother",
  parentsdetails_address_1: ADDRESS
};
const COMPLETE = { minorsnewname_text_1: "Ada", minorsnewname_text_3: "King" };

describe("minorsnewname page", () => {
  it("should render the page title as the heading, with a label on each of the three inputs", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Minor's new name in full");
    expect(view.fields.map((field) => field.label)).toEqual(["Minor's new forenames", "Minor's new middle names (optional)", "Minor's new surname"]);
    expect(view.fields[0].hint).toBe("Titles such as Mr, Mrs, Lady or Sir will not be accepted");
  });

  it("should render the titles hint in Welsh, which /ajnewname already translates", async () => {
    const { req, res, render } = context({}, { locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].hint).toBe("Ni fydd teitlau fel Mr, Mrs, Lady neu Sir yn cael eu derbyn");
  });

  it("should continue to the minor's old name once forenames and surname are given", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: COMPLETE };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/minorsoldname");
  });

  it("should refuse an empty submission, with the specific error for each required field", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Enter the minor's new forenames", href: "#minorsnewname_text_1" },
      { text: "Enter the minor's new surname", href: "#minorsnewname_text_3" }
    ]);
  });

  it("should refuse an over-long surname with its own message", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, minorsnewname_text_3: "a".repeat(101) } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Minor's new surname must be 100 characters or fewer", href: "#minorsnewname_text_3" }]);
  });

  it("should back-link to /parentsdetails when there is one person with parental responsibility", async () => {
    const { req, res, render } = context({
      visited: ["/journeytype", "/parentsdetails"],
      answers: { ...PARENT, parentsdetails_radios_1: "No" }
    });

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/parentsdetails");
  });

  it("should back-link to /additionalparentdetails when the route takes it", async () => {
    const { req, res, render } = context({
      visited: ["/journeytype", "/parentsdetails", "/additionalparentdetails"],
      answers: {
        ...PARENT,
        parentsdetails_radios_1: "Yes",
        additionalparentdetails_text_1: "Charles",
        additionalparentdetails_text_3: "Babbage",
        additionalparentdetails_text_4: "Father"
      }
    });

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/additionalparentdetails");
  });
});

function context(journey: { visited?: string[]; answers?: Record<string, unknown> } = {}, locals: Record<string, unknown> = {}) {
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
  backLink: string | null;
  errors: { text: string; href: string }[];
  fields: { label?: string; hint?: string }[];
}
