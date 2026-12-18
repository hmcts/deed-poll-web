import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./supporting-documents-if-applying-to-change-the-name-of-a-minor.js";

describe("supporting-documents-if-applying-to-change-the-name-of-a-minor page", () => {
  it("should be headed as the spec records it", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Supporting documents for a minor");
  });

  it("should render both captured sections", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.documentsHeading).toBe("Supporting documents");
    expect(view.documents[0]).toBe("birth certificate");
    expect(view.statusHeading).toBe("Marital or relationship status of parent");
    expect(view.statusDocuments).toHaveLength(4);
  });

  it("should ask for evidence of the minor's citizenship (MIN-5), excluding driving licences as the adult page does", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const evidence = model(render).documents.find((document) => document.startsWith("evidence that the minor is a British citizen"));
    expect(evidence).toContain("the minor's certificate of naturalisation or registration");
    expect(evidence).toContain("Driving licences will not be accepted.");
  });

  it("should keep the court order as a guidance line, as captured", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).documents.join("\n")).toContain("court order from your local family court");
  });

  it("should point a Gazette concern at the later question rather than ask for a written request when the minor is at risk", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const documents = model(render).documents;
    expect(documents).toContain(
      "if you think publishing the minor's name change in The Gazette will put the minor in danger, you can tell us about it later in this application"
    );
    expect(documents.join("\n")).not.toContain("not to be published");
  });

  it("should name the minor and never the applicant (D6)", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const text = JSON.stringify(model(render));
    expect(model(render).intro).toBe("Upload the minor's supporting documents on the next page.");
    expect(text.toLowerCase()).not.toContain("applicant");
  });

  it("should carry no fields, because the spec records it as a content page", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields).toEqual([]);
  });

  it("should continue to the shared upload page", async () => {
    const { req, res, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajuploadsupporting");
  });

  it("should go back to the minor's declaration", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/onbehalfofminordeclaration");
  });

  it("should render the translations section in Welsh when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.translationsHeading).toBe("Cyfieithiadau");
    expect(view.documents).toHaveLength(5);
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
  intro: string;
  documentsHeading: string;
  documents: string[];
  statusHeading: string;
  statusDocuments: string[];
  translationsHeading: string;
  fields: unknown[];
}
