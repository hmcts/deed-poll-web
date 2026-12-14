import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { GET, POST } from "./cannot-use-this-service.js";

describe("cannot-use-this-service page", () => {
  it("should state the eligibility position plainly, hedged because the rule is unvalidated (MIN-9)", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe("You may not be able to use this service");
    expect(view.body[1]).toContain("may not be in one of those groups");
  });

  it("should tell the applicant they can continue, so it is an outcome and not a dead end", async () => {
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(model(render).whatNextOptions[0]).toContain("Continue with your application");
  });

  it("should continue to the derived-section page, letting a caseworker decide", async () => {
    const { req, res, redirect } = context();

    await POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/citizenshipsection");
  });

  it("should render Welsh copy when the locale is cy", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe("Efallai na fyddwch yn gallu defnyddio'r gwasanaeth hwn");
  });
});

describe("cannot-use-this-service page on a minor's journey", () => {
  it("should say the minor may not be in one of those groups when the journey is a minor's", async () => {
    const { req, res, render } = minorContext();

    await GET(req, res, vi.fn());

    expect(model(render).body[1]).toBe("From what you have told us about where and when the minor was born, the minor may not be in one of those groups.");
    expect(renderedText(render)).not.toMatch(/applicant|you were born|your nationality/i);
  });

  it("should keep the adult copy when the journey is an adult's", async () => {
    const { req, res, render } = minorContext({ journeytype_radios_1: "Adult" });

    await GET(req, res, vi.fn());

    expect(model(render).body[1]).toContain("where and when you were born");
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

/** A request on a minor's journey, with `answers` beside the journey type. */
function minorContext(answers: Record<string, unknown> = {}, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: { deedPollJourney: { answers: { journeytype_radios_1: "Minor", ...answers }, visited: [] } },
    body: {},
    query: {}
  } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** Everything the most recent render handed the template, as text, to search for wording that names the wrong person. */
function renderedText(render: ReturnType<typeof vi.fn>): string {
  return JSON.stringify(render.mock.calls.at(-1)?.[1]);
}

interface ViewModel {
  title: string;
  body: string[];
  whatNextOptions: string[];
}
