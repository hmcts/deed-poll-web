import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./onbehalfofminordeclaration.js";

const FIELD = "onbehalfofminordeclaration_checkboxes_1";
const DECLARATION = "By ticking this box I/we hereby declare on behalf of the minor that I/we agree to the above statements.";

describe("onbehalfofminordeclaration page", () => {
  it("should title the page as captured, with the checkbox legend beneath it rather than as the heading", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Make a declaration on behalf of the minor");
    expect(view.fields[0]).toMatchObject({ legend: "Declaration", legendIsPageHeading: false });
  });

  it("should show the four statements verbatim, because they are the legal substance of the deed", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.statements).toHaveLength(4);
    expect(view.statements[0]).toMatch(/^I\/we entirely renounce, relinquish and abandon the use of their old name/);
    expect(view.statements[3]).toContain("Re: Parrott, Cox v. Parrott 1946 [Ch]");
  });

  it("should offer the captured declaration sentence as the checkbox", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.map((item) => item.text)).toEqual([DECLARATION]);
  });

  it("should show an error summary linking to the checkbox and not continue when it is not ticked", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "You must tick the box to make the declaration on behalf of the minor", href: `#${FIELD}` }]);
  });

  it("should store the ticked declaration as a list and continue to the minor's supporting documents", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { [FIELD]: DECLARATION } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/supporting-documents-if-applying-to-change-the-name-of-a-minor");
    expect(answers(req)[FIELD]).toEqual([DECLARATION]);
  });

  it("should go back to the citizenship section", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/citizenshipsection");
  });

  it("should keep the submitted value in English when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.fields[0].legend).toBe("Datganiad");
    expect(view.fields[0].items?.[0].value).toBe(DECLARATION);
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: { deedPollJourney: { answers: { journeytype_radios_1: "Minor" }, visited: ["/citizenshipsection"] } },
    body: {},
    query: {}
  } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

function answers(req: Request): Record<string, unknown> {
  return (req.session as unknown as { deedPollJourney: { answers: Record<string, unknown> } }).deedPollJourney.answers;
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface ViewModel {
  title: string;
  backLink: string | null;
  statements: string[];
  errors: { text: string; href: string }[];
  fields: {
    legend?: string;
    legendIsPageHeading: boolean;
    items?: { value: string; text: string }[];
  }[];
}
