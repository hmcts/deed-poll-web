import { emptyJourney } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { describe, expect, it, vi } from "vitest";
import { createJourneyPage } from "./journey-page.js";

const COPY = {
  en: { title: "English title", fields: { journeytype_radios_1: { legend: "English legend" } } },
  cy: { title: "Welsh title", fields: { journeytype_radios_1: { legend: "Welsh legend" } } }
};

describe("createJourneyPage", () => {
  it("should throw naming the missing path when cy does not mirror en", () => {
    const copy = {
      en: { title: "English title", fields: { journeytype_radios_1: { legend: "English legend", hint: "English hint" } } },
      cy: { title: "Welsh title", fields: { journeytype_radios_1: { legend: "Welsh legend" } } }
    };

    expect(() => createJourneyPage("journeytype", copy)).toThrow("Missing from cy: fields.journeytype_radios_1.hint");
  });

  it("should throw naming copy present only in cy, so a renamed key is not half-applied", () => {
    const copy = {
      en: { title: "English title", fields: { journeytype_radios_1: { legend: "English legend" } } },
      cy: { title: "Welsh title", fields: { journeytype_radios_1: { legend: "Welsh legend", hint: "Welsh hint" } } }
    };

    expect(() => createJourneyPage("journeytype", copy)).toThrow("Not in en: fields.journeytype_radios_1.hint");
  });

  it("should throw for an unregistered page id on the first request", () => {
    const { req, res } = context();

    expect(() => createJourneyPage("no-such-page", COPY).GET(req, res, vi.fn())).toThrow('Unknown journey page id "no-such-page"');
  });

  it("should render the template named after the page id", async () => {
    const { req, res, render } = context();

    await createJourneyPage("journeytype", COPY).GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("journeytype", expect.objectContaining({ title: "English title" }));
  });

  it("should render cy copy when the request locale is Welsh", async () => {
    const { req, res, render } = context({ locale: "cy" });

    await createJourneyPage("journeytype", COPY).GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ title: "Welsh title", fields: [{ legend: "Welsh legend" }] });
  });

  it("should submit each answer under the captured `answers[...]` envelope", async () => {
    const { req, res, render } = context();

    await createJourneyPage("journeytype", COPY).GET(req, res, vi.fn());

    expect(model(render).fields[0]).toMatchObject({ name: "journeytype_radios_1", inputName: "answers[journeytype_radios_1]" });
  });

  it("should re-check the applicant's stored answer when a page is revisited", async () => {
    const { req, res, render } = context();
    const page = createJourneyPage("journeytype", COPY);
    req.body = { answers: { journeytype_radios_1: "Minor" } };
    await page.POST(req, res, vi.fn());

    await page.GET(req, res, vi.fn());

    expect(model(render).fields[0].items).toEqual([
      expect.objectContaining({ value: "Adult", checked: false }),
      expect.objectContaining({ value: "Minor", checked: true })
    ]);
  });

  it("should show a suggested value in an unanswered field without storing it", async () => {
    const { req, res, render } = context();
    const page = createJourneyPage("journeytype", COPY, { prefill: () => ({ journeytype_radios_1: "Minor", not_on_this_page: "x" }) });

    await page.GET(req, res, vi.fn());

    expect(model(render).fields[0].items).toEqual([
      expect.objectContaining({ value: "Adult", checked: false }),
      expect.objectContaining({ value: "Minor", checked: true })
    ]);
    expect((req.session as unknown as { deedPollJourney: { answers: Record<string, unknown> } }).deedPollJourney.answers).toEqual({});
  });

  it("should prefer the applicant's own answer to a suggested one", async () => {
    const { req, res, render } = context();
    const page = createJourneyPage("journeytype", COPY, { prefill: () => ({ journeytype_radios_1: "Minor" }) });
    req.body = { answers: { journeytype_radios_1: "Adult" } };
    await page.POST(req, res, vi.fn());

    await page.GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.find((item) => item.checked)?.value).toBe("Adult");
  });

  it("should redirect to the next page when the submission is valid", async () => {
    const { req, res, render, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Adult" } };

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajyourself");
    expect(render).not.toHaveBeenCalled();
  });

  it("should re-render rather than redirect when the submission is invalid", async () => {
    const { req, res, render, redirect } = context();
    req.body = {};

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: expect.any(String), href: "#journeytype_radios_1" }]);
  });

  it("should return to the summary after a page reached by a change link", async () => {
    const { req, res, redirect } = context();
    const page = createJourneyPage("journeytype", COPY);
    req.query = { change: "1" } as Request["query"];
    await page.GET(req, res, vi.fn());
    req.body = { answers: { journeytype_radios_1: "Adult" } };

    await page.POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
  });

  it("should send Back to the summary too, so an edit can be abandoned", async () => {
    const { req, res, render } = context();
    req.query = { change: "1" } as Request["query"];

    await createJourneyPage("journeytype", COPY).GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/check-answers");
  });

  it("should ignore what the change marker SAYS, so a query string cannot choose the destination", async () => {
    const { req, res, redirect } = context();
    const page = createJourneyPage("journeytype", COPY);
    req.query = { change: "https://example.com/phishing" } as Request["query"];
    await page.GET(req, res, vi.fn());
    req.body = { answers: { journeytype_radios_1: "Adult" } };

    await page.POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
  });

  it("should forget the change link once the applicant carries on through the journey", async () => {
    const { req, res, redirect } = context();
    const page = createJourneyPage("journeytype", COPY);
    req.query = { change: "1" } as Request["query"];
    await page.GET(req, res, vi.fn());

    req.query = {} as Request["query"];
    await page.GET(req, res, vi.fn());
    req.body = { answers: { journeytype_radios_1: "Adult" } };
    await page.POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/ajyourself");
  });

  it("should not show a question once the application has been filed", async () => {
    const { req, res, redirect, render } = context();
    req.session = submittedSession();

    await createJourneyPage("journeytype", COPY).GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(302, "/payment-return");
    expect(render).not.toHaveBeenCalled();
  });

  it("should refuse to store an answer once the application has been filed, so the summary cannot claim an edit was sent", async () => {
    const { req, res, redirect } = context();
    req.session = submittedSession();
    req.body = { answers: { journeytype_radios_1: "Minor" } };

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    // 303 so a reload cannot re-post the answer.
    expect(redirect).toHaveBeenCalledWith(303, "/payment-return");
    expect(req.session.deedPollJourney?.answers.journeytype_radios_1).toBe("Adult");
  });

  it("should keep the journey open while only a draft exists, so a refused submission can be corrected", async () => {
    const { req, res, redirect } = context();
    req.session = submittedSession();
    // What a submit the API rejected leaves behind: a draft id and no reference.
    delete req.session.deedPollJourney?.reference;
    req.body = { answers: { journeytype_radios_1: "Minor" } };

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/parentsdetails");
    expect(req.session.deedPollJourney?.answers.journeytype_radios_1).toBe("Minor");
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = { session: {}, body: {}, query: {} } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** A session whose application has been created AND submitted at the API. */
function submittedSession(): Request["session"] {
  return {
    deedPollJourney: { ...emptyJourney(), answers: { journeytype_radios_1: "Adult" }, applicationId: "app-1", reference: "KBDP2026-000123" }
  } as unknown as Request["session"];
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

interface ViewModel {
  title: string;
  backLink: string | null;
  errors: { text: string; href: string }[];
  fields: { name: string; inputName: string; legend?: string; items?: { value: string; text: string; checked: boolean }[] }[];
}
