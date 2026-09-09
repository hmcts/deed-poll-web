import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajnewname.js";

const TITLE = "Applicant's new name in full";
const COMPLETE = { answers: { ajnewname_text_1: "Ada", ajnewname_text_3: "Lovelace" } };

describe("ajnewname page", () => {
  it("should render the page title as the heading, with a label on each of the three inputs", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(TITLE);
    expect(view.fields.map((field) => field.label)).toEqual([
      "Applicant's new forenames",
      "Applicant's new middle names (optional)",
      "Applicant's new surname"
    ]);
  });

  it("should hint that titles are not accepted, per the captured copy", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].hint).toBe("Titles such as Mr, Mrs, Lady or Sir will not be accepted");
  });

  it("should offer no autocomplete, so a browser cannot fill in the name being changed away from", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields.map((field) => field.autocomplete)).toEqual([undefined, undefined, undefined]);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Enw newydd llawn y ceisydd");
    expect(view.fields[0].label).toBe("Enwau cyntaf newydd y ceisydd");
  });

  it("should continue to the old name once forenames and surname are given", async () => {
    const { req, res, redirect } = context();
    req.body = COMPLETE;

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajoldname");
  });

  it("should show an error summary linking to each unanswered required field", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([
      { text: "Enter the applicant's new forenames", href: "#ajnewname_text_1" },
      { text: "Enter the applicant's new surname", href: "#ajnewname_text_3" }
    ]);
  });

  it("should replay what the applicant typed when the page is re-rendered with errors", async () => {
    const { req, res, render } = context();
    req.body = { answers: { ajnewname_text_1: "Ada" } };

    await POST(req, res, vi.fn());

    expect(model(render).fields[0].value).toBe("Ada");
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
  backLink: string | null;
  errors: { text: string; href: string }[];
  fields: { label?: string; hint?: string; autocomplete?: string; value?: string }[];
}
