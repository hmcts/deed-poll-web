import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./britishcitizen.js";

const LEGEND = "Are you a British citizen?";

describe("britishcitizen page", () => {
  it("should title the page with the same words as the h1, which is the radios legend", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LEGEND);
    expect(view.fields[0]).toMatchObject({ legend: LEGEND, legendIsPageHeading: true });
  });

  it('should offer "I don\'t know" and say the application continues either way', async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.fields[0].items?.map((item) => item.text)).toEqual(["Yes", "No", "I don't know"]);
    expect(view.fields[0].hint).toContain("your application can still continue");
  });

  // Nothing stores an uploaded file yet (docs/plans/completed/20261213-upload-evidence-gate.md), so the hint must not promise a check.
  it("should not promise that anyone will check uploaded evidence, in English or Welsh", async () => {
    const english = context();
    const welsh = context({ locale: "cy" });

    await GET(english.req, english.res, vi.fn());
    await GET(welsh.req, welsh.res, vi.fn());

    expect(model(english.render).fields[0].hint).not.toMatch(/caseworker|upload/i);
    expect(model(welsh.render).fields[0].hint).not.toMatch(/gweithiwr achos|uwchlwyth/i);
  });

  it("should show the derived section next", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { britishcitizen_radios_1: "Yes" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/citizenshipsection");
  });

  it("should show an error summary linking to the radios when nothing is selected", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select whether you are a British citizen", href: "#britishcitizen_radios_1" }]);
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("A ydych yn ddinesydd Prydeinig?");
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
  fields: {
    legend?: string;
    legendIsPageHeading: boolean;
    hint?: string;
    items?: { value: string; text: string; checked: boolean }[];
  }[];
}
