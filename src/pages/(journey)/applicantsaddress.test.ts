import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./applicantsaddress.js";

const LEGEND = "Applicant's address";
const COMPLETE = {
  answers: {
    applicantsaddress_address_1: {
      address_line_one: "1 Example Street",
      city: "Exampleton",
      postcode: "AA1 1AA",
      country: "United Kingdom"
    }
  }
};

describe("applicantsaddress page", () => {
  it("should title the page with the same words as the h1, which is the address fieldset legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LEGEND);
    expect(view.fields[0]).toMatchObject({ legend: LEGEND, legendIsPageHeading: true });
  });

  it("should render the six labelled inputs of the GOV.UK address pattern, each autofillable", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].parts).toEqual([
      {
        id: "applicantsaddress_address_1-address_line_one",
        name: "answers[applicantsaddress_address_1][address_line_one]",
        label: "Address line 1",
        value: "",
        autocomplete: "address-line1",
        classes: ""
      },
      {
        id: "applicantsaddress_address_1-address_line_two",
        name: "answers[applicantsaddress_address_1][address_line_two]",
        label: "Address line 2 (optional)",
        value: "",
        autocomplete: "address-line2",
        classes: ""
      },
      {
        id: "applicantsaddress_address_1-city",
        name: "answers[applicantsaddress_address_1][city]",
        label: "Town or city",
        value: "",
        autocomplete: "address-level2",
        classes: "govuk-!-width-two-thirds"
      },
      {
        id: "applicantsaddress_address_1-county",
        name: "answers[applicantsaddress_address_1][county]",
        label: "County (optional)",
        value: "",
        autocomplete: "address-level1",
        classes: "govuk-!-width-two-thirds"
      },
      {
        id: "applicantsaddress_address_1-postcode",
        name: "answers[applicantsaddress_address_1][postcode]",
        label: "Postcode",
        value: "",
        autocomplete: "postal-code",
        classes: "govuk-input--width-10"
      },
      {
        id: "applicantsaddress_address_1-country",
        name: "answers[applicantsaddress_address_1][country]",
        label: "Country",
        value: "",
        autocomplete: "country-name",
        classes: "govuk-!-width-two-thirds"
      }
    ]);
  });

  it("should hint with a single space, not the captured non-breaking-space pair", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].hint).toBe("This must be the applicant's permanent address. This address will be used to send your documents to.");
  });

  it("should render Welsh copy, including a Welsh label on every part", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Cyfeiriad y ceisydd");
    expect(view.fields[0].parts?.map((part) => part.label)).toEqual([
      "Cyfeiriad llinell 1",
      "Cyfeiriad llinell 2 (dewisol)",
      "Tref neu ddinas",
      "Sir (dewisol)",
      "Cod post",
      "Gwlad"
    ]);
  });

  it("should continue to the marital-status question once the address is complete", async () => {
    const { req, res, redirect } = context();
    req.body = COMPLETE;

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajcurrentstatus");
  });

  it("should show an error summary anchored at the first input when nothing is entered", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Enter the applicant's address", href: "#applicantsaddress_address_1-address_line_one" }]);
  });

  it("should name the missing parts, and refuse a UK address with no UK postcode, in Welsh", async () => {
    const partial = context({ locale: "cy" });
    partial.req.body = { answers: { applicantsaddress_address_1: { address_line_one: "1 Stryd Enghraifft", country: "Cymru" } } };

    await POST(partial.req, partial.res, vi.fn());

    // The regression: these two messages were hard-coded English, so a Welsh applicant read
    // "Enter tref neu ddinas, cod post" and "Enter a full UK cod post".
    expect(model(partial.render).errors).toEqual([{ text: "Nodwch tref neu ddinas, cod post", href: "#applicantsaddress_address_1-address_line_one" }]);

    const badPostcode = context({ locale: "cy" });
    badPostcode.req.body = { answers: { applicantsaddress_address_1: { ...COMPLETE.answers.applicantsaddress_address_1, country: "Cymru", postcode: "XXX" } } };

    await POST(badPostcode.req, badPostcode.res, vi.fn());

    expect(model(badPostcode.render).errors).toEqual([{ text: "Nodwch god post llawn y DU", href: "#applicantsaddress_address_1-address_line_one" }]);
  });

  it("should replay each part into its own input when the page is re-rendered with errors", async () => {
    const { req, res, render } = context();
    req.body = { answers: { applicantsaddress_address_1: { address_line_one: "1 Example Street", postcode: "AA1 1AA" } } };

    await POST(req, res, vi.fn());

    const parts = model(render).fields[0].parts ?? [];
    expect(parts.map((part) => part.value)).toEqual(["1 Example Street", "", "", "", "AA1 1AA", ""]);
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
    hint?: string;
    parts?: { id: string; name: string; label: string; value: string; autocomplete: string; classes: string }[];
  }[];
}
