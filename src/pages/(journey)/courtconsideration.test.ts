import { getJourney } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { beforeEach, describe, expect, it, vi } from "vitest";
import { saveDraftPage } from "../../journey/draft-session.js";
import { GET, POST } from "./courtconsideration.js";

const REASONS = "courtconsideration_checkboxes_1";
const TEXT = "courtconsideration_textarea_1";
const TITLE = "Is there anything you want the court to consider?";
const MISSING = "Select if there is anything you want the court to consider, or select 'No, there is nothing else'";
const EXCLUSIVE = "Select 'No, there is nothing else' on its own, or untick it";
const NO_TEXT = "Tell us what you want the court to consider";
const TOO_LONG = "Tell us more must be 1,000 characters or fewer";

describe.each([
  ["adult", "Adult"],
  ["minor", "Minor"]
])("courtconsideration page on the %s route", (_route, journeyType) => {
  beforeEach(() => {
    vi.clearAllMocks();
  });

  it("should refuse the page with the missing message when nothing is ticked", async () => {
    const { req, res, render, redirect } = context(journeyType);

    await POST(req, res, vi.fn());

    expect(redirect).not.toHaveBeenCalled();
    expect(model(render).errors).toEqual([{ text: MISSING, href: `#${REASONS}` }]);
  });

  it("should refuse No, there is nothing else alongside a reason when a crafted post sends both", async () => {
    const { req, res, render } = context(journeyType, { [REASONS]: ["None", "DomesticAbuse"], [TEXT]: "Some text" });

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: EXCLUSIVE, href: `#${REASONS}` }]);
  });

  it("should refuse a value that is not one of the six with the missing message", async () => {
    const { req, res, render } = context(journeyType, { [REASONS]: ["Gazette"] });

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: MISSING, href: `#${REASONS}` }]);
  });

  it("should ask for Tell us more when a reason is ticked and the text is blank after trimming", async () => {
    const { req, res, render } = context(journeyType, { [REASONS]: "Other", [TEXT]: "   " });

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: NO_TEXT, href: `#${TEXT}` }]);
  });

  it("should refuse Tell us more over 1,000 characters, counting a CRLF as one", async () => {
    const { req, res, render } = context(journeyType, { [REASONS]: "Other", [TEXT]: `${"a".repeat(500)}\r\n${"b".repeat(500)}` });

    await POST(req, res, vi.fn());

    expect(model(render).errors).toEqual([{ text: TOO_LONG, href: `#${TEXT}` }]);
  });

  it("should save the codes and the trimmed text, and continue to the documents page, when a reason is ticked", async () => {
    const { req, res, redirect } = context(journeyType, { [REASONS]: ["NonPublication", "Other"], [TEXT]: `  ${"a".repeat(499)}\r\n${"b".repeat(500)}  ` });

    await POST(req, res, vi.fn());

    expect(getJourney(req.session).answers).toMatchObject({
      [REASONS]: ["NonPublication", "Other"],
      [TEXT]: `${"a".repeat(499)}\r\n${"b".repeat(500)}`
    });
    expect(saveDraftPage).toHaveBeenCalledOnce();
    expect(redirect).toHaveBeenCalledWith("/courtconsiderationdocuments");
  });

  it("should save the code None as a list and clear Tell us more, continuing to the declaration", async () => {
    const { req, res, redirect } = context(journeyType, { [REASONS]: "None", [TEXT]: "Typed before choosing No" }, { [TEXT]: "Saved earlier" });

    await POST(req, res, vi.fn());

    const answers = getJourney(req.session).answers;
    expect(answers[REASONS]).toEqual(["None"]);
    // Absent from the journey, so `saveDraftPage` sends the field as `null` (`?? null`), clearing it at the api.
    expect(answers).not.toHaveProperty(TEXT);
    expect(vi.mocked(saveDraftPage).mock.calls[0]?.[1].fields.map((field) => field.name)).toContain(TEXT);
    expect(redirect).toHaveBeenCalledWith("/ajconsent");
  });

  it("should save the same codes whatever the language", async () => {
    const { req, res } = context(journeyType, { [REASONS]: ["DeclarantRequirementsNotMet"], [TEXT]: "Nobody for 10 years" }, {}, { locale: "cy" });

    await POST(req, res, vi.fn());

    expect(getJourney(req.session).answers[REASONS]).toEqual(["DeclarantRequirementsNotMet"]);
  });

  it("should offer the six codes with No, there is nothing else after an or divider, marked exclusive", async () => {
    const { req, res, render } = context(journeyType);

    await GET(req, res, vi.fn());

    const items = model(render).fields[0].items ?? [];
    expect(items.map((item) => item.value ?? `divider:${item.divider}`)).toEqual([
      "NonPublication",
      "DomesticAbuse",
      "SeparatedOrEstranged",
      "DeclarantRequirementsNotMet",
      "Other",
      "divider:or",
      "None"
    ]);
    expect(items.at(-1)).toMatchObject({ text: "No, there is nothing else", behaviour: "exclusive" });
  });

  it("should make the checkboxes legend the h1 and render Tell us more as a 1,000-character text area below it", async () => {
    const { req, res, render } = context(journeyType);

    await GET(req, res, vi.fn());

    const view = model(render);
    expect(view.title).toBe(TITLE);
    expect(view.fields[0]).toMatchObject({ legend: TITLE, legendIsPageHeading: true, hint: "Select all that apply." });
    expect(view.fields[1]).toMatchObject({
      name: TEXT,
      type: "textarea",
      label: "Tell us more",
      legendIsPageHeading: false,
      maxLength: 1000,
      hint: "Explain what you want the court to consider and why. You can upload evidence on the next page."
    });
  });
});

describe("courtconsideration page copy", () => {
  it("should describe the applicant on the adult route", async () => {
    const { req, res, render } = context("Adult");

    await GET(req, res, vi.fn());

    expect(optionTexts(render)).toEqual([
      "The applicant does not want their change of name published in The Gazette",
      "There are domestic abuse concerns",
      "The applicant is separated or estranged from their family",
      "The applicant has not known anyone for 10 years who can make the statutory declaration",
      "Something else",
      "No, there is nothing else"
    ]);
  });

  it("should describe the minor and the parent answering on the minor route", async () => {
    const { req, res, render } = context("Minor");

    await GET(req, res, vi.fn());

    expect(optionTexts(render)).toEqual([
      "I do not want the minor's change of name published in The Gazette",
      "There are domestic abuse concerns",
      "The minor's parents are separated or estranged",
      "I have not known anyone for 10 years who can make the statutory declaration",
      "Something else",
      "No, there is nothing else"
    ]);
  });

  it("should back-link to the supporting documents", async () => {
    const { req, res, render } = context("Adult");

    await GET(req, res, vi.fn());

    expect(model(render).backLink).toBe("/ajuploadsupporting");
  });

  it("should render the Welsh copy, which holds English placeholders, when the locale is cy", async () => {
    const { req, res, render } = context("Adult", {}, {}, { locale: "cy" });

    await GET(req, res, vi.fn());

    expect(model(render).title).toBe(TITLE);
  });
});

function context(journeyType: string, posted: Record<string, unknown> = {}, saved: Record<string, unknown> = {}, locals: Record<string, unknown> = {}) {
  const render = vi.fn();
  const redirect = vi.fn();
  const req = {
    session: { deedPollJourney: { answers: { journeytype_radios_1: journeyType, ...saved }, visited: [] } },
    body: { answers: posted },
    query: {}
  } as unknown as Request;
  const res = { render, redirect, locals } as unknown as Response;
  return { req, res, render, redirect };
}

/** The view model handed to Nunjucks by the most recent render. */
function model(render: ReturnType<typeof vi.fn>): ViewModel {
  return render.mock.calls.at(-1)?.[1] as ViewModel;
}

function optionTexts(render: ReturnType<typeof vi.fn>): (string | undefined)[] {
  return (model(render).fields[0].items ?? []).filter((item) => item.value !== undefined).map((item) => item.text);
}

interface ViewModel {
  title: string;
  backLink: string | null;
  errors: { text: string; href: string }[];
  fields: {
    name: string;
    legend?: string;
    label?: string;
    legendIsPageHeading: boolean;
    hint?: string;
    items?: { value?: string; text?: string; divider?: string; behaviour?: string }[];
  }[];
}
