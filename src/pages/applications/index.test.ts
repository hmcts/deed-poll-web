import path from "node:path";
import { fileURLToPath } from "node:url";
import { type ApplicationSummary, listApplications } from "@hmcts/deed-poll-api-client";
import type { Request, Response } from "express";
import nunjucks from "nunjucks";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { respondToDraftFailure } from "../../journey/draft-failure.js";
import { GET } from "./index.js";

vi.mock("@hmcts/deed-poll-api-client");
vi.mock("../../journey/draft-failure.js", () => ({ respondToDraftFailure: vi.fn() }));

const HERE = path.dirname(fileURLToPath(import.meta.url));

const GOVUK_FRONTEND = path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", "..");

const env = nunjucks.configure(
  [
    GOVUK_FRONTEND,
    path.join(HERE, ".."),
    path.join(HERE, "../(components)"),
    path.join(HERE, "../(errors)"),
    path.join(HERE, "../../../libs/express-govuk-starter/src/govuk-frontend/views")
  ],
  { autoescape: true }
);

/** What the locale middleware merges into every page's locals, reduced to what this template reads. */
const LOCALE_LOCALS = {
  serviceConfig: { contactFormUrl: "https://contact.example/", contactPhone: "0300 000 0000", openingHours: "Monday to Friday" },
  common: { callChargesLink: "https://www.gov.uk/call-charges", findOutAboutCallCharges: "Find out about call charges" }
};

const STATUS_LABELS = [
  ["IN_PROGRESS", "In progress"],
  ["CONFIRMATION_NEEDED", "We need you to confirm"],
  ["MORE_INFORMATION_NEEDED", "We need more information"],
  ["RECEIVED", "Received"],
  ["BEING_CONSIDERED", "Being considered"],
  ["SIGNATURE_NEEDED", "Sign and return your deed poll"],
  ["BEING_ENROLLED", "Being enrolled"],
  ["ENROLLED", "Enrolled"],
  ["RETURNED", "Returned"]
] as const;

describe("/applications", () => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should ask the api for drafts and submitted applications with the citizen's own token", async () => {
    listed([]);
    const { req, res } = context();

    await GET(req, res, vi.fn());

    expect(listApplications).toHaveBeenCalledWith("tok", expect.anything(), { include: "submitted" });
  });

  for (const [status, label] of STATUS_LABELS) {
    it(`should label ${status} as "${label}"`, async () => {
      listed([draft({ status })]);
      const { req, res, render } = context();

      await GET(req, res, vi.fn());

      expect(cards(render)[0]?.tag?.text).toBe(label);
      expect(html(render)).toMatch(new RegExp(`<p class="govuk-body">\\s*<strong class="govuk-tag[^"]*">\\s*${label}`));
    });
  }

  it("should render a card with no tag when the api sends a status this page does not know", async () => {
    // The adapter reads a status it does not know as null.
    listed([draft({ status: null })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.tag).toBeUndefined();
    // The phase banner carries a tag of its own, so this looks for the card's.
    expect(html(render)).not.toMatch(/<p class="govuk-body">\s*<strong class="govuk-tag/);
  });

  it("should say how long the step usually takes when the api has a figure", async () => {
    listed([submitted({ nextStep: { usualDays: 14, isLongerThanUsual: false } })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.nextStep).toBe("This step usually takes about 14 days.");
    expect(html(render)).toContain('<p class="govuk-body">This step usually takes about 14 days.</p>');
  });

  it("should say about 1 day, not 1 days, when the step usually takes one day", async () => {
    listed([submitted({ nextStep: { usualDays: 1, isLongerThanUsual: false } })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.nextStep).toBe("This step usually takes about 1 day.");
  });

  it("should say it is taking longer than usual, with no number, when the api says so", async () => {
    listed([submitted({ nextStep: { usualDays: 28, isLongerThanUsual: true } })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.nextStep).toBe("This is taking longer than usual.");
    const page = html(render);
    expect(page).toContain('<p class="govuk-body">This is taking longer than usual.</p>');
    expect(page).not.toMatch(/28 days/);
  });

  it("should show no timing line on a submitted application the api has no figure for", async () => {
    listed([submitted({ nextStep: null })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.nextStep).toBeUndefined();
    expect(html(render)).not.toMatch(/This step usually takes|longer than usual/);
  });

  it("should show no timing line on a draft card the api gives no figure for", async () => {
    listed([draft()]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.nextStep).toBeUndefined();
    expect(html(render)).not.toMatch(/This step usually takes|longer than usual/);
  });

  it("should give a Welsh visitor the timing line in English until it is translated", async () => {
    listed([submitted({ nextStep: { usualDays: 14, isLongerThanUsual: false } })]);
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.nextStep).toBe("This step usually takes about 14 days.");
  });

  it("should call an application with no new name yet a New application", async () => {
    listed([draft({ title: null })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.title).toBe("New application");
  });

  it("should title a card with the new name and keep the api's order", async () => {
    listed([draft({ id: "a", title: "Ada Lovelace" }), draft({ id: "b", title: "Grace Hopper" })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render).map((card) => card.title)).toEqual(["Ada Lovelace", "Grace Hopper"]);
  });

  it("should show a draft's start date and the date it is saved until, in the service's date format", async () => {
    listed([draft({ startedAt: "2026-12-01T10:00:00Z", expiresAt: "2027-06-01T10:00:00Z" })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.rows).toEqual([
      { key: { text: "Started" }, value: { text: "1 December 2026" } },
      { key: { text: "Saved until" }, value: { text: "1 June 2027" } }
    ]);
  });

  it("should show a submitted application's reference and submission date, and no saved-until date", async () => {
    listed([
      draft({
        status: "RECEIVED",
        action: "NONE",
        isDeletable: false,
        isPaid: true,
        reference: "KBDP2026-000123",
        startedAt: "2026-12-01T10:00:00Z",
        submittedAt: "2026-12-10T10:00:00Z",
        expiresAt: null
      })
    ]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const [card] = cards(render);
    expect(card?.rows).toEqual([
      { key: { text: "Reference" }, value: { text: "KBDP2026-000123" } },
      { key: { text: "Submitted" }, value: { text: "10 December 2026" } },
      { key: { text: "Started" }, value: { text: "1 December 2026" } }
    ]);
    expect(card?.paid).toBeUndefined();
  });

  it("should write a late summer evening's date as the next day, in London time", async () => {
    listed([draft({ startedAt: "2026-06-30T23:30:00Z", expiresAt: null })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.rows).toEqual([{ key: { text: "Started" }, value: { text: "1 July 2026" } }]);
  });

  it("should leave out a row whose date the api sent is not a date", async () => {
    listed([draft({ startedAt: "not a date", expiresAt: "2027-06-01T10:00:00Z" })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.rows).toEqual([{ key: { text: "Saved until" }, value: { text: "1 June 2027" } }]);
  });

  it("should leave out the Started row when the api has no start date", async () => {
    listed([draft({ startedAt: null })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.rows.map((row) => row.key.text)).toEqual(["Saved until"]);
  });

  it("should tell the citizen they have paid on a paid draft", async () => {
    listed([draft({ isPaid: true, isDeletable: false })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(cards(render)[0]?.paid).toBe("You've paid. Continue to send your application.");
    expect(html(render)).toContain("You&#39;ve paid. Continue to send your application.");
  });

  it("should offer Continue as a CSRF-protected post, and Delete as a link, on a deletable draft", async () => {
    listed([draft({ id: "d-1", title: "Ada Lovelace" })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(page).toMatch(/<form[^>]*method="post"[^>]*action="\/applications\/d-1\/continue"/);
    expect(page).toContain('href="/applications/d-1/delete"');
    expect(page).toContain('<span class="govuk-visually-hidden"> Ada Lovelace</span>');
    expect(count(page, /name="_csrf"/g)).toBe(2);
  });

  it("should offer Continue but no Delete on a draft that is not deletable", async () => {
    listed([draft({ id: "d-1", isDeletable: false, isPaid: true })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(page).toContain('action="/applications/d-1/continue"');
    expect(page).not.toContain("/applications/d-1/delete");
  });

  it("should offer no action on an application the api offers none for and that cannot be deleted", async () => {
    listed([draft({ id: "s-1", status: "BEING_CONSIDERED", action: "NONE", isDeletable: false, submittedAt: "2026-12-10T10:00:00Z" })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(cards(render)[0]).toMatchObject({ continue: undefined, delete: undefined });
    expect(page).not.toContain("/applications/s-1/");
  });

  it("should say there are no applications, and still offer to start one and the postal line, when the list is empty", async () => {
    listed([]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(page).toContain("You have no applications.");
    expect(page).not.toContain("govuk-summary-card");
    expect(page).toContain("Start a new application");
    expect(page).toContain("Applications you made by post are not shown here. To ask about one, contact the court.");
    expect(page).toContain('href="https://contact.example/"');
    expect(page).toContain("0300 000 0000");
  });

  it("should start a new application through /start-again, asking it to keep the open draft", async () => {
    listed([draft()]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(page).toMatch(/<form[^>]*method="post"[^>]*action="\/start-again"/);
    expect(page).toContain('<input type="hidden" name="_keepDraft" value="keep">');
  });

  it("should show the success banner after a delete", async () => {
    listed([]);
    const { req, res, render } = context();
    Object.assign(req, { query: { deleted: "1" } });

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(page).toContain("govuk-notification-banner--success");
    expect(page).toContain("Application deleted");
    expect(page).not.toContain("govuk-error-summary");
  });

  it("should show the error summary when a delete was refused because the draft holds a payment", async () => {
    listed([draft({ isPaid: true, isDeletable: false })]);
    const { req, res, render } = context();
    Object.assign(req, { query: { notDeleted: "holds-payment" } });

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(page).toContain("govuk-error-summary");
    expect(page).toContain("There is a problem");
    expect(page).toContain("This application has a payment and cannot be deleted");
    expect(page).not.toContain("govuk-notification-banner");
  });

  it("should show the error summary when a new application was refused because the citizen has three in progress", async () => {
    listed([draft(), draft(), draft()]);
    const { req, res, render } = context();
    Object.assign(req, { query: { notStarted: "too-many-drafts" } });

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(page).toContain("govuk-error-summary");
    expect(page).toContain("You already have 3 applications in progress. Finish or delete one before you start another.");
    expect(page).not.toContain("This application has a payment and cannot be deleted");
  });

  it("should show neither the banner nor the error summary on an ordinary visit", async () => {
    listed([draft()]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(page).not.toContain("govuk-error-summary");
    expect(page).not.toContain("govuk-notification-banner");
  });

  it("should give the page exactly one h1, carrying the title", async () => {
    listed([draft(), draft({ id: "d-2" })]);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    const page = html(render);
    expect(count(page, /<h1[\s>]/g)).toBe(1);
    expect(page).toMatch(/<h1[^>]*>\s*Your applications\s*</);
  });

  it("should render the same copy in English for a Welsh visitor until it is translated", async () => {
    listed([draft({ title: null })]);
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("applications/index", expect.objectContaining({ title: "Your applications" }));
    expect(cards(render)[0]?.title).toBe("New application");
  });

  it("should give a Welsh visitor the contact labels already translated elsewhere", async () => {
    listed([]);
    const { req, res, render } = context({ locale: "cy" });

    await GET(req, res, vi.fn());

    expect(render).toHaveBeenCalledWith("applications/index", expect.objectContaining({ sendMessage: "Anfonwch neges atom", telephone: "Ffôn" }));
  });

  it("should show a problem page, and log only the error kind, when the api cannot be reached", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "unavailable", message: "connect ECONNREFUSED" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, render, status } = context();

    await GET(req, res, vi.fn());

    expect(status).toHaveBeenCalledWith(503);
    expect(render).toHaveBeenCalledWith("draft-notice", {
      title: "Sorry, there is a problem with the service",
      body: "We could not show your applications. Try again later."
    });
    expect(logged).toHaveBeenCalledWith("Could not list the citizen's applications: unavailable");
    logged.mockRestore();
  });

  it("should show the problem page when the api times out", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "timeout", message: "slow" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, render, status } = context();

    await GET(req, res, vi.fn());

    expect(status).toHaveBeenCalledWith(503);
    expect(render).toHaveBeenCalledWith("draft-notice", expect.objectContaining({ title: "Sorry, there is a problem with the service" }));
    logged.mockRestore();
  });

  it("should show the problem page, not end the session, when the api refuses this service's credential", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "auth", status: 403, message: "403" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, status } = context();

    await GET(req, res, vi.fn());

    expect(status).toHaveBeenCalledWith(503);
    expect(respondToDraftFailure).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("should end the session when the api says the citizen's sign-in is over", async () => {
    vi.mocked(listApplications).mockResolvedValue({ ok: false, error: { kind: "unauthorized", message: "401" } });
    const logged = vi.spyOn(console, "error").mockImplementation(() => undefined);
    const { req, res, render } = context();

    await GET(req, res, vi.fn());

    expect(respondToDraftFailure).toHaveBeenCalledWith("session-over", req, res);
    expect(render).not.toHaveBeenCalled();
    logged.mockRestore();
  });

  it("should send a signed-out visitor to sign in and back here, without asking the api", async () => {
    const { req, res, redirect } = context({}, false);

    await GET(req, res, vi.fn());

    expect(redirect).toHaveBeenCalledWith("/login?returnTo=%2Fapplications");
    expect(listApplications).not.toHaveBeenCalled();
  });
});

function listed(applications: ApplicationSummary[]): void {
  vi.mocked(listApplications).mockResolvedValue({ ok: true, data: applications });
}

function draft(overrides: Partial<ApplicationSummary> = {}): ApplicationSummary {
  return {
    id: "d-1",
    kind: "adult",
    title: "Ada Lovelace",
    status: "IN_PROGRESS",
    action: "CONTINUE",
    startedAt: "2026-12-01T10:00:00Z",
    updatedAt: "2026-12-02T10:00:00Z",
    expiresAt: "2027-06-01T10:00:00Z",
    submittedAt: null,
    reference: null,
    isDeletable: true,
    isPaid: false,
    nextStep: null,
    ...overrides
  };
}

function submitted(overrides: Partial<ApplicationSummary> = {}): ApplicationSummary {
  return draft({
    status: "RECEIVED",
    action: "NONE",
    isDeletable: false,
    isPaid: true,
    reference: "KBDP2026-000123",
    submittedAt: "2026-12-10T10:00:00Z",
    expiresAt: null,
    ...overrides
  });
}

function context(locals: Record<string, unknown> = {}, isSignedIn = true) {
  const render = vi.fn();
  const redirect = vi.fn();
  const status = vi.fn(() => ({ render }));
  const session = isSignedIn ? { citizenSignIn: { citizen: { uid: "u", accessToken: "tok" } } } : {};
  const req = { session, query: {} } as unknown as Request;
  const res = { render, redirect, status, locals } as unknown as Response;
  return { req, res, render, redirect, status };
}

function cards(render: ReturnType<typeof vi.fn>): Card[] {
  return (render.mock.calls[0]?.[1] as { applications: Card[] } | undefined)?.applications ?? [];
}

/** The page as the browser gets it: the handler's own view model through the real template. */
function html(render: ReturnType<typeof vi.fn>): string {
  const [view, model] = render.mock.calls[0] as [string, Record<string, unknown>];
  return env.render(`${view}.njk`, { ...LOCALE_LOCALS, csrfToken: "a-token", ...model });
}

function count(page: string, pattern: RegExp): number {
  return page.match(pattern)?.length ?? 0;
}

interface Card {
  title: string;
  tag?: { text: string };
  nextStep?: string;
  rows: { key: { text: string }; value: { text: string } }[];
  paid?: string;
  continue?: unknown;
  delete?: unknown;
}
