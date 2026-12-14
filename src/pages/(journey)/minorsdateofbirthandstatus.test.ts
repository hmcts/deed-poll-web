import type { Request, Response } from "express";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { GET, POST } from "./minorsdateofbirthandstatus.js";

const LEGEND = "Minor's date of birth";
const FIELD = "minorsdateofbirthandstatus_date_1";
const ANCHOR = `#${FIELD}-day`;

describe("minorsdateofbirthandstatus page", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-14T12:00:00Z"));
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("should title the page with the same words as the h1, which is the date fieldset legend (D2)", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LEGEND);
    expect(view.fields).toHaveLength(1);
    expect(view.fields[0]).toMatchObject({ type: "date", legend: LEGEND, legendIsPageHeading: true, hint: "For example, 27 3 2015" });
  });

  it("should go back to /minorsmaritalstatus", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/minorsmaritalstatus");
  });

  it.each([
    { label: "nothing entered", date: undefined, text: "Enter the minor's date of birth" },
    { label: "an impossible day", date: { day: "99", month: "6", year: "2015" }, text: "Minor's date of birth must include a real day" },
    { label: "a future date", date: { day: "1", month: "1", year: "2027" }, text: "Minor's date of birth must be in the past" },
    {
      label: "an 18th birthday today",
      date: { day: "14", month: "12", year: "2008" },
      text: "The minor must be 17 or under. If they are 18 or over, go back and choose Adult"
    }
  ])("should refuse $label with its own message", async ({ date, text }) => {
    const { req, res, render, redirect } = context();
    req.body = date ? { answers: { [FIELD]: date } } : {};

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text, href: ANCHOR }]);
  });

  it.each([
    { age: 16, year: "2010", destination: "/minorsconsentletter" },
    { age: 17, year: "2009", destination: "/minorsconsentletter" },
    { age: 15, year: "2011", destination: "/ajnationality" }
  ])("should continue to $destination when the minor is $age", async ({ year, destination }) => {
    const { req, res, redirect } = context();
    req.body = { answers: { [FIELD]: { day: "1", month: "6", year } } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(destination);
  });

  it("should render the Welsh date part labels when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].parts?.map((part) => part.label)).toEqual(["Diwrnod", "Mis", "Blwyddyn"]);
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: { deedPollJourney: { answers: { journeytype_radios_1: "Minor" }, visited: [] } }, body: {}, query: {} } as unknown as Request;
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
  fields: { type: string; legend?: string; legendIsPageHeading: boolean; hint?: string; parts?: { label: string }[] }[];
}
