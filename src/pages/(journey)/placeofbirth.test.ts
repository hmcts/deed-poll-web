import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./placeofbirth.js";

const LABEL = "Which country were you born in?";

describe("placeofbirth page", () => {
  it("should title the page with the same words as the h1, which is the select's label", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(LABEL);
    expect(view.fields[0]).toMatchObject({ type: "select", label: LABEL, legendIsPageHeading: true });
  });

  it("should offer a full country register rather than a free-text box (NAT-7)", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    // NAT-7 asserts a managed list of more than 50 entries. The leading empty option is not a country.
    expect(model(render).fields[0].items?.length ?? 0).toBeGreaterThan(150);
  });

  it("should open on an empty option, so a skipped question does not submit the first country", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const items = model(render).fields[0].items ?? [];
    expect(items[0]).toMatchObject({ value: "", text: "Choose a country", selected: true });
    expect(items[1].selected).toBe(false);
  });

  it("should re-select the applicant's stored country when the page is revisited", async () => {
    const { req, res, render } = context();
    req.body = { answers: { placeofbirth_select_1: "Gibraltar" } };
    await POST(req, res, vi.fn());

    await GET(req, res, vi.fn());

    const items = model(render).fields[0].items ?? [];
    expect(items.filter((item) => item.selected).map((item) => item.value)).toEqual(["Gibraltar"]);
  });

  it("should continue to the date of birth once a country is chosen", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { placeofbirth_select_1: "England" } };

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/dateofbirth");
  });

  it("should show an error summary linking to the select when nothing is chosen", async () => {
    const { req, res, render, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: "Select the country you were born in", href: "#placeofbirth_select_1" }]);
  });

  it("should reject a country that is not in the register", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { placeofbirth_select_1: "Atlantis" } };

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
  });

  it("should render Welsh country names when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    const items = model(render).fields[0].items ?? [];
    expect(items[0].text).toBe("Dewiswch wlad");
    expect(items.find((item) => item.value === "United Kingdom")?.text).toBe("Y Deyrnas Unedig");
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
    type: string;
    label?: string;
    legendIsPageHeading: boolean;
    items?: { value: string; text: string; selected: boolean }[];
  }[];
}
