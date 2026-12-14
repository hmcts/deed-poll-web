import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./minorsoldname.js";

const COMPLETE = { minorsoldname_text_1: "Augusta", minorsoldname_text_3: "Byron" };

describe("minorsoldname page", () => {
  it("should render the page title as the heading, with a label on each of the three inputs", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Minor's old name in full");
    expect(view.fields.map((field) => field.label)).toEqual(["Minor's old forenames", "Minor's old middle names (optional)", "Minor's old surname"]);
    expect(view.fields[1].hint).toBe(
      "You must state any middle names shown on the minor's birth certificate or leave blank if the minor does not have a middle name."
    );
  });

  it("should back-link to /minorsnewname", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/minorsnewname");
  });

  it("should render the Welsh page, mirroring the English structure", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).fields).toHaveLength(3);
  });

  it("should continue to the minor's marital status once forenames and surname are given", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: COMPLETE };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/minorsmaritalstatus");
  });

  it("should refuse an empty submission, with the specific error for each required field", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Enter the minor's old forenames", href: "#minorsoldname_text_1" },
      { text: "Enter the minor's old surname", href: "#minorsoldname_text_3" }
    ]);
  });

  it("should refuse an over-long forename with its own message", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ...COMPLETE, minorsoldname_text_1: "a".repeat(101) } };

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: "Minor's old forenames must be 100 characters or fewer", href: "#minorsoldname_text_1" }]);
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
  fields: { label?: string; hint?: string }[];
}
