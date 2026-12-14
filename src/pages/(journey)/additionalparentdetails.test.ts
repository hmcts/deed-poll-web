import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./additionalparentdetails.js";

const COMPLETE = { additionalparentdetails_text_1: "Charles", additionalparentdetails_text_3: "Babbage", additionalparentdetails_text_4: "Father" };

describe("additionalparentdetails page", () => {
  it("should render the page title as the heading, with the labels' double space removed", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Additional parent or guardian");
    expect(view.fields.map((field) => field.label)).toEqual([
      "Additional parent or guardian's forenames",
      "Additional parent or guardian's middle names (optional)",
      "Additional parent or guardian's surname",
      "What is their relationship to the minor?"
    ]);
  });

  it("should hint the relationship with the captured copy", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[3].hint).toBe("Are they the minor's mother, father or guardian");
  });

  it("should render the Welsh page, mirroring the English structure", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).fields).toHaveLength(4);
  });

  it("should continue to the minor's new name once the required details are given", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: COMPLETE };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/minorsnewname");
  });

  it("should refuse an empty submission, with the specific error for each required field", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Enter the additional parent or guardian's forenames", href: "#additionalparentdetails_text_1" },
      { text: "Enter the additional parent or guardian's surname", href: "#additionalparentdetails_text_3" },
      { text: "Enter their relationship to the minor", href: "#additionalparentdetails_text_4" }
    ]);
  });

  it("should refuse an over-long middle name with its own message", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, additionalparentdetails_text_2: "a".repeat(101) } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([
      { text: "Additional parent or guardian's middle names must be 100 characters or fewer", href: "#additionalparentdetails_text_2" }
    ]);
  });

  it("should carry no double spaces in any citizen-facing copy", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    const copy = [view.title, ...view.fields.flatMap((field) => [field.label, field.hint])];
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
  errors: { text: string; href: string }[];
  fields: { label?: string; hint?: string }[];
}
