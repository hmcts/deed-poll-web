import { emptyJourney } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { endAndLandOnTimedOut } from "../auth/session-lifetime.js";
import { signOut } from "../auth/sign-out.js";
import { openDraft, saveDraftPage } from "./draft-session.js";
import { createJourneyPage } from "./journey-page.js";

vi.mock("../auth/session-lifetime.js", () => ({ endAndLandOnTimedOut: vi.fn() }));
vi.mock("../auth/sign-out.js", () => ({ signOut: vi.fn() }));

const COPY = {
  en: { title: "English title", fields: { journeytype_radios_1: { legend: "English legend" } } },
  cy: { title: "Welsh title", fields: { journeytype_radios_1: { legend: "Welsh legend" } } }
};

describe("createJourneyPage with a saved application", () => {
  beforeEach(() => {
    vi.mocked(openDraft).mockResolvedValue({ ok: true });
    vi.mocked(saveDraftPage).mockResolvedValue({ ok: true });
    vi.mocked(endAndLandOnTimedOut).mockClear();
    vi.mocked(saveDraftPage).mockClear();
  });

  it("should save the page before moving on", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Adult" } };

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(saveDraftPage).toHaveBeenCalledWith(req, expect.objectContaining({ path: "/journeytype" }));
    expect(redirect).toHaveBeenCalledWith("/ajyourself");
  });

  it("should not save a page that failed validation", async () => {
    const { req, res } = context();
    vi.mocked(saveDraftPage).mockClear();

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(saveDraftPage).not.toHaveBeenCalled();
  });

  it("should save the page and then sign out, rather than move on, on Save and sign out", async () => {
    const { req, res, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Adult" }, _action: "save-and-sign-out" };
    vi.mocked(signOut).mockClear();

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(saveDraftPage).toHaveBeenCalledWith(req, expect.objectContaining({ path: "/journeytype" }));
    expect(vi.mocked(saveDraftPage).mock.invocationCallOrder[0]).toBeLessThan(vi.mocked(signOut).mock.invocationCallOrder[0] ?? 0);
    expect(signOut).toHaveBeenCalledWith(req, res);
    expect(redirect).not.toHaveBeenCalled();
  });

  it("should show the page's errors and sign nobody out when Save and sign out finds the page invalid", async () => {
    const { req, res, render } = context();
    req.body = { _action: "save-and-sign-out" };
    vi.mocked(signOut).mockClear();

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(saveDraftPage).not.toHaveBeenCalled();
    expect(signOut).not.toHaveBeenCalled();
    expect(model(render).errors.length).toBeGreaterThan(0);
  });

  it("should sign nobody out when the save fails, and keep the citizen's input on the page", async () => {
    const { req, res, render } = context();
    req.body = { answers: { journeytype_radios_1: "Adult" }, _action: "save-and-sign-out" };
    vi.mocked(saveDraftPage).mockResolvedValue({ ok: false, failure: "unavailable" });
    vi.mocked(signOut).mockClear();

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(signOut).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalled();
  });

  it("should not let a page's own POST handle Save and sign out", async () => {
    const { req, res } = context();
    req.body = { answers: { journeytype_radios_1: "Adult" }, _action: "save-and-sign-out" };
    const post = vi.fn(async () => true);
    vi.mocked(signOut).mockClear();

    await createJourneyPage("journeytype", COPY, { post }).POST(req, res, vi.fn());

    expect(post).not.toHaveBeenCalled();
    expect(signOut).toHaveBeenCalled();
  });

  it("should run neither the page's own POST nor a save when the form was rendered against another draft", async () => {
    const { req, res, render, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Adult" }, _draft: "d-1" };
    const post = vi.fn(async () => true);

    await createJourneyPage("journeytype", COPY, { post }).POST(req, res, vi.fn());

    expect(post).not.toHaveBeenCalled();
    expect(saveDraftPage).not.toHaveBeenCalled();
    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors[0].text).toContain("changed in another window");
  });

  it("should end the session and land on the timed-out page when the api refuses the bearer", async () => {
    const { req, res, redirect } = context();
    vi.mocked(openDraft).mockResolvedValue({ ok: false, failure: "session-over" });

    await createJourneyPage("journeytype", COPY).GET(req, res, vi.fn());

    expect(endAndLandOnTimedOut).toHaveBeenCalledWith(req, res, "token-refused");
    expect(redirect).not.toHaveBeenCalled();
  });

  it("should say the saved application is no longer available, with a way to start again, when it has gone", async () => {
    const { req, res, render } = context();
    vi.mocked(openDraft).mockResolvedValue({ ok: false, failure: "gone" });

    await createJourneyPage("journeytype", COPY).GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith(
      "draft-notice",
      expect.objectContaining({ title: "Your saved application is no longer available", startAgainPath: "/start-again" })
    );
  });

  it("should send the citizen to Your applications with the limit's error on TOO_MANY_DRAFTS, and keep the session", async () => {
    const { req, res, render, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Adult" } };
    vi.mocked(saveDraftPage).mockResolvedValue({ ok: false, failure: "too-many" });

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith(303, "/applications?notStarted=too-many-drafts");
    expect(render).not.toHaveBeenCalled();
    expect(endAndLandOnTimedOut).not.toHaveBeenCalled();
  });

  it("should show the unavailable page, not the page, when a page's own load fails on a GET", async () => {
    const { req, res, render } = context();
    const load = vi.fn(async () => ({ ok: false, failure: "unavailable" }) as const);

    await createJourneyPage("journeytype", COPY, { load }).GET(req, res, vi.fn());

    expect(load).toHaveBeenCalledWith(req);
    expect(res.status).toHaveBeenCalledWith(503);
    expect(render).toHaveBeenCalledWith("draft-notice", expect.objectContaining({ title: "Sorry, there is a problem with the service" }));
  });

  it("should show the unavailable page and run no page POST when a page's own load fails on a POST", async () => {
    const { req, res, render } = context();
    const post = vi.fn(async () => true);
    const load = vi.fn(async () => ({ ok: false, failure: "unavailable" }) as const);

    await createJourneyPage("journeytype", COPY, { load, post }).POST(req, res, vi.fn());

    expect(post).not.toHaveBeenCalled();
    expect(saveDraftPage).not.toHaveBeenCalled();
    expect(render).toHaveBeenCalledWith("draft-notice", expect.objectContaining({ title: "Sorry, there is a problem with the service" }));
  });

  it("should render the page once its own load succeeds", async () => {
    const { req, res, render } = context();
    const load = vi.fn(async () => ({ ok: true }) as const);

    await createJourneyPage("journeytype", COPY, { load }).GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("journeytype", expect.anything());
  });

  it("should keep the citizen's input beside a stale-revision message and not move on", async () => {
    const { req, res, render, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Minor" } };
    vi.mocked(saveDraftPage).mockResolvedValue({ ok: false, failure: "stale" });

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    const view = model(render);
    expect(view.errors[0].text).toContain("changed in another window");
    expect(view.fields[0].items?.find((item) => item.checked)?.value).toBe("Minor");
  });

  it("should say the answers are too large on the page", async () => {
    const { req, res, render } = context();
    req.body = { answers: { journeytype_radios_1: "Minor" } };
    vi.mocked(saveDraftPage).mockResolvedValue({ ok: false, failure: "too-large" });

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(model(render).errors[0].text).toContain("too long to save");
  });

  it("should keep the input and the session when the api is unavailable on a save", async () => {
    const { req, res, render, redirect } = context();
    req.body = { answers: { journeytype_radios_1: "Minor" } };
    vi.mocked(saveDraftPage).mockResolvedValue({ ok: false, failure: "unavailable" });

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).fields[0].items?.find((item) => item.checked)?.value).toBe("Minor");
    expect(endAndLandOnTimedOut).not.toHaveBeenCalled();
  });

  it("should show the posted input when the draft cannot be read on a POST", async () => {
    const { req, res, render } = context();
    req.body = { answers: { journeytype_radios_1: "Minor" } };
    vi.mocked(openDraft).mockResolvedValue({ ok: false, failure: "unavailable" });

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    expect(model(render).fields[0].items?.find((item) => item.checked)?.value).toBe("Minor");
    expect(saveDraftPage).not.toHaveBeenCalled();
  });

  it("should answer 503 with the notice when the draft cannot be read on a GET", async () => {
    const { req, res, render } = context();
    vi.mocked(openDraft).mockResolvedValue({ ok: false, failure: "unavailable" });

    await createJourneyPage("journeytype", COPY).GET(req, res, vi.fn());

    expect(res.status).toHaveBeenCalledWith(503);
    expect(render).toHaveBeenCalledWith("draft-notice", expect.objectContaining({ title: "Sorry, there is a problem with the service" }));
  });

  it("should still return to the summary on the next post after a failed save from a change link", async () => {
    const { req, res, redirect } = context();
    const page = createJourneyPage("journeytype", COPY);
    req.query = { change: "1" } as Request["query"];
    await page.GET(req, res, vi.fn());
    req.body = { answers: { journeytype_radios_1: "Adult" } };
    vi.mocked(saveDraftPage).mockResolvedValueOnce({ ok: false, failure: "unavailable" });
    await page.POST(req, res, vi.fn());

    await page.POST(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/check-answers");
  });
});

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

  it("should throw for an unregistered page id on the first request", async () => {
    const { req, res } = context();

    await expect(createJourneyPage("no-such-page", COPY).GET(req, res, vi.fn())).rejects.toThrow('Unknown journey page id "no-such-page"');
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

    expect(redirect).toHaveBeenCalledWith(302, "/confirmation");
    expect(render).not.toHaveBeenCalled();
  });

  it("should refuse to store an answer once the application has been filed, so the summary cannot claim an edit was sent", async () => {
    const { req, res, redirect } = context();
    req.session = submittedSession();
    req.body = { answers: { journeytype_radios_1: "Minor" } };

    await createJourneyPage("journeytype", COPY).POST(req, res, vi.fn());

    // 303 so a reload cannot re-post the answer.
    expect(redirect).toHaveBeenCalledWith(303, "/confirmation");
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

describe("createJourneyPage with a minor copy override", () => {
  const BASE = {
    en: {
      title: "Applicant's nationality",
      fields: { ajnationality_radios_1: { legend: "Applicant's nationality", options: { "British citizen": { text: "British citizen" } } } }
    },
    cy: {
      title: "Cenedligrwydd y ceisydd",
      fields: { ajnationality_radios_1: { legend: "Cenedligrwydd y ceisydd", options: { "British citizen": { text: "Dinesydd Prydeinig" } } } }
    }
  };
  const MINOR = {
    en: {
      title: "What is the minor's nationality?",
      fields: { ajnationality_radios_1: { legend: "What is the minor's nationality?", options: { "British citizen": { text: "A British citizen" } } } }
    },
    cy: {
      title: "Minor cy title",
      fields: { ajnationality_radios_1: { legend: "Minor cy legend", options: { "British citizen": { text: "Minor cy option" } } } }
    }
  };

  beforeEach(() => {
    vi.mocked(openDraft).mockResolvedValue({ ok: true });
    vi.mocked(saveDraftPage).mockResolvedValue({ ok: true });
  });

  it("should render the minor copy when the journey is a minor's", async () => {
    const { req, res, render } = context();
    req.session = sessionWith("Minor");

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR }).GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ title: "What is the minor's nationality?", fields: [{ legend: "What is the minor's nationality?" }] });
  });

  it("should render the base copy when the journey is an adult's", async () => {
    const { req, res, render } = context();
    req.session = sessionWith("Adult");

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR }).GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ title: "Applicant's nationality", fields: [{ legend: "Applicant's nationality" }] });
  });

  it("should render the minor's cy copy when a minor's journey is viewed in Welsh", async () => {
    const { req, res, render } = context({ locale: "cy" });
    req.session = sessionWith("Minor");

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR }).GET(req, res, vi.fn());

    expect(model(render)).toMatchObject({ title: "Minor cy title", fields: [{ legend: "Minor cy legend" }] });
  });

  it("should keep the option values when an override changes the option text", async () => {
    const { req, res, render } = context();
    req.session = sessionWith("Minor");

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR }).GET(req, res, vi.fn());

    expect(model(render).fields[0].items?.[0]).toMatchObject({ value: "British citizen", text: "A British citizen" });
  });

  it("should hand the minor copy to post when the journey is a minor's", async () => {
    const { req, res } = context();
    req.session = sessionWith("Minor");
    req.body = { answers: { ajnationality_radios_1: "British citizen" } };
    const post = vi.fn(() => false);

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR, post }).POST(req, res, vi.fn());

    expect(post).toHaveBeenCalledWith(expect.objectContaining({ copy: expect.objectContaining({ title: "What is the minor's nationality?" }) }));
  });

  it("should hand the minor copy to view on a GET when the journey is a minor's", async () => {
    const { req, res } = context();
    req.session = sessionWith("Minor");
    const view = vi.fn(() => ({}));

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR, view }).GET(req, res, vi.fn());

    expect(view).toHaveBeenCalledWith(expect.objectContaining({ copy: expect.objectContaining({ title: "What is the minor's nationality?" }) }));
  });

  it("should hand the minor copy to view on a POST refused by validation when the journey is a minor's", async () => {
    const { req, res } = context();
    req.session = sessionWith("Minor");
    const view = vi.fn(() => ({}));

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR, view }).POST(req, res, vi.fn());

    expect(view).toHaveBeenCalledWith(expect.objectContaining({ copy: expect.objectContaining({ title: "What is the minor's nationality?" }) }));
  });

  it("should render the minor copy when a minor's save fails", async () => {
    const { req, res, render } = context();
    req.session = sessionWith("Minor");
    req.body = { answers: { ajnationality_radios_1: "British citizen" } };
    vi.mocked(saveDraftPage).mockResolvedValue({ ok: false, failure: "unavailable" });

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR }).POST(req, res, vi.fn());

    expect(model(render).title).toBe("What is the minor's nationality?");
  });

  it("should render the minor copy when a minor's form was rendered against another draft", async () => {
    const { req, res, render } = context();
    req.session = sessionWith("Minor");
    req.body = { answers: { ajnationality_radios_1: "British citizen" }, _draft: "d-1" };

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR }).POST(req, res, vi.fn());

    expect(model(render).title).toBe("What is the minor's nationality?");
    expect(model(render).errors[0].text).toContain("changed in another window");
  });

  it("should render the minor copy on a refused POST when the journey is a minor's", async () => {
    const { req, res, render } = context();
    req.session = sessionWith("Minor");

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR }).POST(req, res, vi.fn());

    expect(model(render).title).toBe("What is the minor's nationality?");
  });

  it("should render the base copy when the draft cannot be read on a POST, since there are no answers to choose by", async () => {
    const { req, res, render } = context();
    req.session = sessionWith("Minor");
    req.body = { answers: { ajnationality_radios_1: "British citizen" } };
    vi.mocked(openDraft).mockResolvedValue({ ok: false, failure: "unavailable" });

    await createJourneyPage("ajnationality", BASE, { minorCopy: MINOR }).POST(req, res, vi.fn());

    expect(model(render).title).toBe("Applicant's nationality");
  });

  it("should throw at load when the minor copy's cy does not mirror its en", () => {
    const minorCopy = { en: { title: "Minor title", fields: { ajnationality_radios_1: { legend: "Minor legend" } } }, cy: { title: "Minor cy title" } };

    expect(() => createJourneyPage("ajnationality", BASE, { minorCopy })).toThrow('Page "ajnationality (minor)" cy copy does not mirror en.');
  });

  it("should throw at load when the minor copy names a path the page's copy does not have", () => {
    const minorCopy = {
      en: { fields: { ajnationality_radio_1: { legend: "Minor legend" } } },
      cy: { fields: { ajnationality_radio_1: { legend: "Minor legend" } } }
    };

    expect(() => createJourneyPage("ajnationality", BASE, { minorCopy })).toThrow("fields.ajnationality_radio_1");
  });
});

function context(locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const res = { render, redirect, locals } as unknown as Response;
  Object.assign(res, { status: vi.fn(() => ({ render })) });
  const req = { session: {}, body: {}, query: {} } as unknown as Request;
  return { req, res, render, redirect };
}

/** A session whose application has been created AND submitted at the API. */
function submittedSession(): Request["session"] {
  return {
    deedPollJourney: { ...emptyJourney(), answers: { journeytype_radios_1: "Adult" }, applicationId: "app-1", reference: "KBDP2026-000123" }
  } as unknown as Request["session"];
}

/** A session whose open journey is of the given type. */
function sessionWith(journeyType: string): Request["session"] {
  return { deedPollJourney: { ...emptyJourney(), answers: { journeytype_radios_1: journeyType } } } as unknown as Request["session"];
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
