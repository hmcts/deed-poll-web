import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./dateofbirth.js";

const LEGEND = "What is your date of birth?";
const FIELD = "dateofbirth_date_1";

describe("dateofbirth page", () => {
  it("should title the page with the same words as the h1, which is the date fieldset legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LEGEND);
    expect(view.fields[0]).toMatchObject({ type: "date", legend: LEGEND, legendIsPageHeading: true });
  });

  it("should hint with an example date, as the GOV.UK dates pattern requires", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].hint).toBe("For example, 27 3 1982");
  });

  it("should render three labelled inputs whose ids the error summary can anchor to", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].parts).toEqual([
      { id: `${FIELD}-day`, name: `answers[${FIELD}][day]`, label: "Day", value: "", autocomplete: undefined, classes: "govuk-input--width-2" },
      {
        id: `${FIELD}-month`,
        name: `answers[${FIELD}][month]`,
        label: "Month",
        value: "",
        autocomplete: undefined,
        classes: "govuk-input--width-2"
      },
      { id: `${FIELD}-year`, name: `answers[${FIELD}][year]`, label: "Year", value: "", autocomplete: undefined, classes: "govuk-input--width-4" }
    ]);
  });

  it("should ask about a parent when the date and place make the applicant a section 1 (1) candidate", async () => {
    const { req, res, redirect } = context({}, { placeofbirth_select_1: "England" });
    req.body = { answers: { [FIELD]: { day: "3", month: "6", year: "1990" } } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/parentstatusatbirth");
  });

  it("should ask about British citizenship for a pre-Act birth", async () => {
    const { req, res, redirect } = context({}, { placeofbirth_select_1: "England" });
    req.body = { answers: { [FIELD]: { day: "3", month: "6", year: "1975" } } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/britishcitizen");
  });

  it("should show the eligibility outcome for a birth outside every recognised category", async () => {
    const { req, res, redirect } = context({}, { placeofbirth_select_1: "Ukraine" });
    req.body = { answers: { [FIELD]: { day: "3", month: "6", year: "1990" } } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/cannot-use-this-service");
  });

  it("should show an error summary anchored at the day input when nothing is entered", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Enter your date of birth", href: `#${FIELD}-day` }]);
  });

  it("should replay each part into its own input when the page is re-rendered with errors", async () => {
    const { req, res, render } = context();
    req.body = { answers: { [FIELD]: { day: "31", month: "2", year: "1990" } } };

    await POST(req, res, vi.fn());

    expect(model(render).fields[0].parts?.map((part) => part.value)).toEqual(["31", "2", "1990"]);
  });

  it("should say what is wrong with an unusable date, in a sentence rather than the question repeated", async () => {
    const { req, res, render } = context();
    req.body = { answers: { [FIELD]: { day: "99", month: "6", year: "1990" } } };

    await POST(req, res, vi.fn());

    // Not "What is your date of birth? must include a real day", which is what assembling the message
    // from the fieldset legend produced — a date input has no label, so the legend was all there was.
    expect(model(render).errors).toEqual([{ text: "Date of birth must include a real day", href: `#${FIELD}-day` }]);
  });

  it("should say what is wrong with an unusable date in Welsh when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });
    req.body = { answers: { [FIELD]: { day: "1", month: "1", year: "3000" } } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Rhaid i'r dyddiad geni fod yn y gorffennol", href: `#${FIELD}-day` }]);
  });

  it("should render Welsh part labels when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].parts?.map((part) => part.label)).toEqual(["Diwrnod", "Mis", "Blwyddyn"]);
  });
});

/** `answers` seeds state from EARLIER pages — the place of birth this page branches on is one of them. */
function context(locals: Record<string, unknown> = {}, answers: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { deedPollJourney: { answers, visited: [] } }, body: {}, query: {} } as unknown as Request;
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
    type: string;
    legend?: string;
    legendIsPageHeading: boolean;
    hint?: string;
    parts?: { id: string; name: string; label: string; value: string; autocomplete?: string; classes: string }[];
  }[];
}
