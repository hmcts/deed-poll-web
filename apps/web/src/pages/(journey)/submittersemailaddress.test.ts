import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./submittersemailaddress.js";

const FIELD = "submittersemailaddress_email_1";
const HINT = "Enter the email address you would like all correspondence regarding this application sent to.";

describe("submittersemailaddress page", () => {
  it("should make the label the h1, so the question is not announced twice", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Email address");
    expect(view.fields[0]).toMatchObject({ type: "email", label: "Email address", legendIsPageHeading: true, autocomplete: "email" });
  });

  it("should keep the captured hint, which is what tells this email apart from a representative's", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].hint).toBe(HINT);
  });

  it("should continue to the contact number page when an address is given", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { [FIELD]: "applicant@example.com" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/contacttelephonenumber");
  });

  it("should show an error summary linking to the input when nothing is entered", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Enter the email address correspondence should be sent to", href: `#${FIELD}` }]);
  });

  it("should reject an address in the wrong format with the GOV.UK wording", async () => {
    const { req, res, render } = context();
    req.body = { answers: { [FIELD]: "applicant" } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Enter an email address in the correct format, like name@example.com", href: `#${FIELD}` }]);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Cyfeiriad e-bost");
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
  errors: { text: string; href: string }[];
  fields: { type: string; label?: string; hint?: string; autocomplete?: string; legendIsPageHeading: boolean }[];
}
