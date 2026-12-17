import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./contacttelephonenumber.js";

const FIELD = "contacttelephonenumber_number_1";

describe("contacttelephonenumber page", () => {
  it("should render a tel input with the GOV.UK autocomplete token, not the captured text one (D1)", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Contact number");
    expect(view.fields[0]).toMatchObject({ type: "tel", label: "Contact number", legendIsPageHeading: true, autocomplete: "tel" });
  });

  it("should size the input to its answer, as the captured width class does", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].classes).toBe("govuk-input--width-10");
  });

  it("should accept a number written the way people write phone numbers (D1)", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { [FIELD]: "+44 1632 960001" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
  });

  it("should show an error summary linking to the input when nothing is entered", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Enter a contact telephone number", href: `#${FIELD}` }]);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Rhif cyswllt");
  });

  it("should caption the page with the last section", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).sectionCaption).toBe("Section 6 of 6: Contact details");
  });

  it("should caption the Welsh page with the English placeholder until the Welsh is provided", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).sectionCaption).toBe("Section 6 of 6: Contact details");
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
  sectionCaption?: string;
  errors: { text: string; href: string }[];
  fields: { type: string; label?: string; classes?: string; autocomplete?: string; legendIsPageHeading: boolean }[];
}
