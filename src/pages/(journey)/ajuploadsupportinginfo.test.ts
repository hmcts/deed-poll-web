import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./ajuploadsupportinginfo.js";

describe("ajuploadsupportinginfo page", () => {
  it("should be headed as the spec records it", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Supporting documents for an adult");
  });

  it("should list the seven documents the spec records, verbatim on the citizenship item", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.documents).toHaveLength(7);
    expect(view.documents[0]).toContain("driving licences will not be accepted");
  });

  it.each(["en", "cy"])("should point a Gazette concern at the later question rather than ask for a written request in %s", async (locale) => {
    const { req, res, render } = context({ locale });

    await GET(req, res, vi.fn());

    const documents = model(render).documents;
    expect(documents.at(-1)).toBe(
      "if you think publishing your name change in The Gazette will put you in danger, you can tell us about it later in this application"
    );
    expect(documents.join("\n")).not.toContain("not to be published");
  });

  it("should ask for a certified translation of any document not in English or Welsh", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).translations).toContain("certified translator");
  });

  it("should carry no fields, because the spec records it as a content page", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).fields).toEqual([]);
  });

  it("should continue to the upload page", async () => {
    const { req, res, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajuploadsupporting");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("Dogfennau ategol ar gyfer oedolyn");
    expect(view.documents).toHaveLength(7);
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
  documents: string[];
  translations: string;
  fields: unknown[];
}
