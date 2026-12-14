import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET as getNewName } from "./ajnewname.js";
import { GET, POST } from "./legalrepresentative.js";

const ADDRESS = { address_line_one: "1 Example Street", city: "Exampleton", postcode: "AA1 1AA", country: "United Kingdom" };
const COMPLETE = {
  legalrepresentative_text_1: "Grace Hopper",
  legalrepresentative_email_1: "rep@example.com",
  legalrepresentative_address_1: ADDRESS
};
// Each trail carries its branch's `/ajyourself` answer: back links follow the route the answers take.
const LEGAL_REP_TRAIL = {
  visited: ["/journeytype", "/ajyourself"],
  answers: { journeytype_radios_1: "Adult", ajyourself_radios_1: "No, I am a legal representative changing a client's name" }
};
const ON_BEHALF_TRAIL = {
  visited: ["/journeytype", "/ajyourself", "/consentlettertolodgeonbehalfofanadult"],
  answers: {
    journeytype_radios_1: "Adult",
    ajyourself_radios_1: "No, I am completing this form on behalf of someone else, who is unable to complete the form"
  }
};

describe("legalrepresentative page", () => {
  it("should render 'Your details' as the heading, with the captured intro and a label on each field", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Your details");
    expect(view.intro).toBe(
      "Enter your details as the legal representative or person completing this form on behalf of someone else who is changing their name"
    );
    expect(view.fields.map((field) => field.label ?? field.legend)).toEqual(["Full name", "Email address", "Address"]);
    expect(view.fields.map((field) => field.legendIsPageHeading ?? false)).toEqual([false, false, false]);
  });

  it("should hint the email with the captured copy that tells it apart from the correspondence email", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[1].hint).toBe("We will use this email address to contact you if there are any queries with the application");
  });

  it("should render Welsh copy, mirroring the English structure", async () => {
    const { req, res, render } = context({}, { locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.fields[1].label).toBe("Cyfeiriad e-bost");
    expect(view.fields[2].parts?.[0].label).toBe("Cyfeiriad llinell 1");
  });

  it("should continue to the applicant's new name once every detail is given", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: COMPLETE };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajnewname");
  });

  it("should refuse an empty submission, with an error for each field", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Enter your full name", href: "#legalrepresentative_text_1" },
      { text: "Enter your email address", href: "#legalrepresentative_email_1" },
      { text: "Enter your address", href: "#legalrepresentative_address_1-address_line_one" }
    ]);
  });

  it("should refuse each field left empty on its own", async () => {
    for (const name of Object.keys(COMPLETE)) {
      const { req, res, render, redirect } = context();
      req.body = { answers: { ...COMPLETE, [name]: undefined } };

      await POST(req, res, vi.fn());

      expect(redirect).not.toHaveBeenCalled();
      expect(model(render).errors).toHaveLength(1);
      expect(model(render).errors[0].href).toContain(name);
    }
  });

  it("should refuse a malformed email address", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, legalrepresentative_email_1: "rep@example" } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([
      { text: "Enter an email address in the correct format, like name@example.com", href: "#legalrepresentative_email_1" }
    ]);
  });

  it("should refuse a full name over 100 characters", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, legalrepresentative_text_1: "a".repeat(101) } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Full name must be 100 characters or fewer", href: "#legalrepresentative_text_1" }]);
  });

  it("should refuse an email address over 256 characters", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, legalrepresentative_email_1: `${"a".repeat(250)}@example.com` } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Email address must be 256 characters or fewer", href: "#legalrepresentative_email_1" }]);
  });

  it("should name the missing address parts", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, legalrepresentative_address_1: { address_line_one: "1 Example Street", country: "United Kingdom" } } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Enter town or city, postcode", href: "#legalrepresentative_address_1-address_line_one" }]);
  });

  it("should refuse a UK address whose postcode is not a UK postcode", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, legalrepresentative_address_1: { ...ADDRESS, postcode: "XXX" } } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Enter a full UK postcode", href: "#legalrepresentative_address_1-address_line_one" }]);
  });

  it("should back-link to /ajyourself on the legal-rep trail", async () => {
    const { req, res, render } = context(LEGAL_REP_TRAIL);

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/ajyourself");
  });

  it("should back-link to the consent letter on the on-behalf trail", async () => {
    const { req, res, render } = context(ON_BEHALF_TRAIL);

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/consentlettertolodgeonbehalfofanadult");
  });

  it("should give /ajnewname a back link to this page on both branches", async () => {
    for (const trail of [LEGAL_REP_TRAIL, ON_BEHALF_TRAIL]) {
      const { req, res, render } = context({ ...trail, visited: [...trail.visited, "/legalrepresentative"] });

      await getNewName(req, res, vi.fn());

      expect(model(render).backLink).toBe("/legalrepresentative");
    }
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
    legendIsPageHeading?: boolean;
    hint?: string;
    parts?: { label: string }[];
  }[];
}
