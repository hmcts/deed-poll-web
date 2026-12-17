/**
 * Compiles every journey template for real, with the GOV.UK macros.
 *
 * The per-page tests mock `res.render` and assert the view model, which is the right level for copy and
 * branching — but it means nothing at unit level ever COMPILES a `.njk`. A mistyped block name, a
 * template that stopped extending `journey-question.njk`, or a macro argument the base template no longer
 * passes all reach a browser untouched by `yarn test`.
 *
 * Asserts structure, not markup: that the page renders, that it renders one posting form carrying the
 * CSRF field, and that its heading is where the page intends it to be. Wording is the page tests' job.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import { pageForId } from "@hmcts/deed-poll-journey";
import nunjucks from "nunjucks";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const GOVUK_FRONTEND = path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", "..");

const VIEW_PATHS = [
  GOVUK_FRONTEND,
  path.join(HERE, "../pages/(journey)"),
  path.join(HERE, "../pages/(components)"),
  path.join(HERE, "../../libs/express-govuk-starter/src/govuk-frontend/views")
];

/**
 * Pages whose h1 is the page title rather than a field's legend, and so override `page_heading`.
 *
 * Listed here because the distinction is an accessibility rule, not a style: a page asking ONE question
 * must not announce it twice, and a page asking several must not leave the fields headingless.
 */
const OWN_HEADING = new Set([
  "ajnewname",
  "legalrepresentative",
  "ajoldname",
  "parentsdetails",
  "additionalparentdetails",
  "minorsnewname",
  "minorsoldname",
  "ajuploadsupporting",
  "ajuploadsupportinginfo",
  "supporting-documents-if-applying-to-change-the-name-of-a-minor",
  "onbehalfofminordeclaration",
  "consentlettertolodgeonbehalfofanadult",
  "minorsconsentletter",
  "citizenshipsection",
  "cannot-use-this-service"
]);

/**
 * Template locals a page's `view` option supplies beyond its fields.
 *
 * Placeholder wording — this file asserts structure, and the page tests assert the copy. What matters is
 * that every local the template reads is PRESENT, so a section that only renders when its copy exists is
 * rendered here too.
 */
const EXTRAS: Record<string, Record<string, unknown>> = {
  ajuploadsupporting: {
    quality: "Quality",
    formatsHeading: "Document formats",
    formats: "Formats",
    namingHeading: "How to name documents",
    naming: "Naming",
    filesHeading: "Files you have added",
    files: [],
    remaining: 7,
    remainingText: "You can add 7 more files",
    uploadButton: "Upload file",
    removeButton: "Remove"
  },
  legalrepresentative: { intro: "Intro" },
  parentsdetails: { intro: "Intro" },
  consentlettertolodgeonbehalfofanadult: {
    intro: "Intro",
    wholeLetter: "Whole letter",
    quality: "Quality",
    naming: "Naming",
    formatsHeading: "Document formats",
    formats: "Formats",
    filesHeading: "Files you have added",
    files: [],
    remaining: 7,
    remainingText: "You can add 7 more files",
    uploadButton: "Upload file",
    removeButton: "Remove"
  },
  minorsconsentletter: {
    intro: "Intro",
    witness: "Witness",
    wholeLetter: "Whole letter",
    quality: "Quality",
    naming: "Naming",
    formatsHeading: "Document formats",
    formats: "Formats",
    filesHeading: "Files you have added",
    files: [],
    remaining: 7,
    remainingText: "You can add 7 more files",
    uploadButton: "Upload file",
    removeButton: "Remove"
  },
  ajuploadsupportinginfo: {
    intro: "Intro",
    documents: ["A document"],
    translationsHeading: "Translations",
    translations: "Translations copy",
    privacy: "Privacy"
  },
  "supporting-documents-if-applying-to-change-the-name-of-a-minor": {
    intro: "Intro",
    documentsHeading: "Supporting documents",
    documentsIntro: "Documents intro",
    documents: ["A document"],
    statusHeading: "Marital or relationship status",
    statusIntro: "Status intro",
    statusDocuments: ["A status document"],
    translationsHeading: "Translations",
    translations: "Translations copy",
    privacy: "Privacy"
  },
  onbehalfofminordeclaration: { statements: ["A statement"] },
  citizenshipsection: {
    summary: "Summary",
    isUndetermined: false,
    detailsSummary: "How we worked this out",
    detailsIntro: "Details intro",
    basis: ["A reason"]
  },
  "cannot-use-this-service": {
    body: ["A paragraph"],
    whatNext: "What you can do next",
    whatNextOptions: ["An option"]
  }
};

/** The text a field-as-heading page's h1 carries, by the field type `model` gives the first field. */
const HEADING_TEXT: Record<string, string> = { radios: "A legend", checkboxes: "A legend", date: "A legend", address: "A legend" };

const env = nunjucks.configure(VIEW_PATHS, { autoescape: true });

describe("journey templates", () => {
  const ids = [
    "journeytype",
    "ajyourself",
    "legalrepresentative",
    "ajnewname",
    "ajoldname",
    "applicantsaddress",
    "ajcurrentstatus",
    "parentsdetails",
    "additionalparentdetails",
    "minorsnewname",
    "minorsoldname",
    "minorsmaritalstatus",
    "minorsdateofbirthandstatus",
    "ajnationality",
    "naturalisation",
    "placeofbirth",
    "dateofbirth",
    "parentstatusatbirth",
    "britishcitizen",
    "onbehalfofminordeclaration",
    "ajconsent",
    "submittersemailaddress",
    "contacttelephonenumber",
    // The journey pages that render a heading of their own. Absent from this list,
    // `ajuploadsupporting` shipped its h1 after three h2s and nothing noticed — including
    // `OWN_HEADING` below, which claimed a page-title heading the page did not have.
    "ajuploadsupportinginfo",
    "supporting-documents-if-applying-to-change-the-name-of-a-minor",
    "ajuploadsupporting",
    "consentlettertolodgeonbehalfofanadult",
    "minorsconsentletter",
    "citizenshipsection",
    "cannot-use-this-service"
  ];

  for (const id of ids) {
    describe(id, () => {
      const html = env.render(`${id}.njk`, model(id));

      it("should render one posting form carrying the CSRF field", () => {
        expect(count(html, /<form[^>]*method="post"/gi)).toBe(1);
        expect(html).toContain('name="_csrf"');
      });

      it("should render an input for every field the page defines", () => {
        for (const field of pageForId(id).fields) {
          expect(html, field.name).toContain(`answers[${field.name}]`);
        }
      });

      it("should put the h1 where the page intends it", () => {
        // Exactly one h1 either way. Two is the defect the base template's `page_heading` block exists to
        // prevent, and none is a page with no heading at all.
        expect(count(html, /<h1[\s>]/gi)).toBe(1);
        expect(/<h1[^>]*>\s*The page title\s*</.test(html), "title as h1").toBe(OWN_HEADING.has(id));
      });

      it("should render its h1 before any h2", () => {
        // `ajuploadsupporting` made its file input's legend the h1, which the base template renders
        // INSIDE the form — so the page's own three `<h2>` sections came first and a heading-navigation
        // user met "Document formats" before learning what the page asked for. Not caught by the e2e axe
        // gate: `heading-order` and `page-has-heading-one` are best-practice rules, and the suite runs
        // only the WCAG tags.
        const firstH1 = html.search(/<h1[\s>]/i);
        const firstH2 = html.search(/<h2[\s>]/i);

        if (firstH2 !== -1) expect(firstH1, `h1 at ${firstH1}, first h2 at ${firstH2}`).toBeLessThan(firstH2);
      });

      it("should show the section caption once, directly above or inside the h1 and before the heading text", () => {
        const caption = captionFor(id);
        const captionAt = html.indexOf(`<span class="govuk-caption-l">${caption}</span>`);
        const h1At = html.search(/<h1[\s>]/i);
        const h1End = html.indexOf("</h1>", h1At);

        expect(count(html, /govuk-caption-l/g)).toBe(1);
        expect(captionAt, "caption rendered").toBeGreaterThan(-1);
        if (OWN_HEADING.has(id)) {
          // The page title is the h1, so the caption is the element immediately before it.
          expect(html.slice(captionAt, h1At)).toMatch(/^<span class="govuk-caption-l">[^<]*<\/span>\s*$/);
        } else {
          // A label or legend is the h1, so the caption is inside it and read with the question.
          expect(captionAt).toBeGreaterThan(h1At);
          expect(captionAt).toBeLessThan(html.indexOf(HEADING_TEXT[pageForId(id).fields[0].type] ?? "A label", h1At));
          expect(captionAt).toBeLessThan(h1End);
        }
      });
    });
  }

  it("should escape the section caption and the question it is read with", () => {
    const html = env.render("journeytype.njk", {
      ...model("journeytype"),
      sectionCaption: "<b>Section</b>",
      fields: [{ ...(model("journeytype").fields as Record<string, unknown>[])[0], legend: "<i>Question</i>" }]
    });

    expect(html).toContain("&lt;b&gt;Section&lt;/b&gt;");
    expect(html).toContain("&lt;i&gt;Question&lt;/i&gt;");
    expect(html).not.toContain("<b>Section</b>");
  });

  it("should show no caption on a page outside every section", () => {
    const html = env.render("journeytype.njk", { ...model("journeytype"), sectionCaption: undefined });

    expect(html).not.toContain("govuk-caption-l");
    expect(count(html, /<h1[\s>]/gi)).toBe(1);
  });

  it("should render the error summary, with each entry linking to its field", () => {
    const html = env.render("ajnewname.njk", {
      ...model("ajnewname"),
      errors: [{ text: "Enter the applicant's new first name", href: "#ajnewname_text_1" }],
      errorSummaryTitle: "There is a problem"
    });

    expect(html).toContain("govuk-error-summary");
    expect(html).toContain('href="#ajnewname_text_1"');
  });
});

/**
 * The held-file list renders only with a file held, so the loop above (`files: []`) never compiles it. Both
 * upload pages share it through `upload-file-list.njk`.
 */
describe.each(["ajuploadsupporting", "consentlettertolodgeonbehalfofanadult", "minorsconsentletter"])("%s with a file held", (id) => {
  const html = env.render(`${id}.njk`, { ...model(id), files: [{ id: "file-1", name: "letter.pdf", sizeMb: "0.1" }] });

  it("should list the file with a remove form of its own, each form carrying the CSRF field", () => {
    expect(html).toContain("letter.pdf");
    expect(html).toContain('name="remove" value="file-1"');
    expect(count(html, /<form[^>]*method="post"/gi)).toBe(2);
    expect(count(html, /name="_csrf"/gi)).toBe(2);
  });
});

/**
 * `check-answers` is not a question page, so it is outside the loop above. Its one rule worth compiling for: a
 * journey holding evidence the api has not stored gets the contact route and no form to pay with
 * (`docs/plans/completed/20261213-upload-evidence-gate.md`).
 */
describe("check-answers template", () => {
  const CHECK_ANSWERS_LOCALS = {
    title: "The page title",
    errorSummaryTitle: "There is a problem",
    errors: [],
    groups: [],
    complete: true,
    csrfToken: "a-token",
    submitButton: "Submit",
    submitButtonId: "submit",
    cannotSendHeading: "You cannot send this application online yet",
    sendMessage: "Send us a message",
    telephone: "Telephone",
    serviceConfig: { contactFormUrl: "https://contact.example/", contactPhone: "0300 000 0000", openingHours: "Monday to Friday" },
    common: { callChargesLink: "https://www.gov.uk/call-charges", findOutAboutCallCharges: "Find out about call charges" }
  };

  it("should render the evidence error and the contact route, and no form, while evidence is unstored", () => {
    const html = env.render("check-answers.njk", {
      ...CHECK_ANSWERS_LOCALS,
      evidenceErrors: [{ text: "Not sent", href: "/ajuploadsupporting" }]
    });

    expect(html).toContain("govuk-error-summary");
    expect(html).toContain('href="/ajuploadsupporting"');
    expect(html).toContain('href="https://contact.example/"');
    expect(count(html, /<form[^>]*method="post"/gi)).toBe(0);
    expect(html).not.toContain('id="submit"');
  });

  it("should render the Submit form, and no error summary, once every held file is stored", () => {
    const html = env.render("check-answers.njk", { ...CHECK_ANSWERS_LOCALS, evidenceErrors: [] });

    expect(html).not.toContain("govuk-error-summary");
    expect(count(html, /<form[^>]*method="post"/gi)).toBe(1);
    expect(html).toContain('id="submit"');
    expect(html).toContain('name="_csrf"');
  });

  it("should show no section caption, even with one in its locals", () => {
    const html = env.render("check-answers.njk", { ...CHECK_ANSWERS_LOCALS, evidenceErrors: [], sectionCaption: "Section 6 of 6: Contact details" });

    expect(html).not.toContain("govuk-caption-l");
  });
});

/**
 * The view model `journey-page.ts` builds, reduced to what a template reads.
 *
 * Built from the real page definition rather than from a fixture, so a field type added to a definition
 * with no branch in `journey-fields.njk` fails here.
 */
function model(id: string): Record<string, unknown> {
  const page = pageForId(id);

  return {
    title: "The page title",
    backLink: "/back",
    errors: [],
    hasUpload: page.hasUpload === true,
    continue: "Continue",
    csrfToken: "a-token",
    sectionCaption: captionFor(id),
    fields: page.fields.map((field) => ({
      name: field.name,
      inputName: `answers[${field.name}]`,
      type: field.type,
      label: field.type === "address" || field.type === "date" ? undefined : "A label",
      legend: "A legend",
      legendIsPageHeading: !OWN_HEADING.has(id),
      items: field.options?.map((option) => ({ value: option.value, text: option.value, checked: false })),
      parts: partsFor(field.type, field.name),
      accept: undefined
    })),
    ...EXTRAS[id]
  };
}

/** A stand-in caption naming the page's real section, so a page given the wrong one is visible in a failure. */
function captionFor(id: string): string {
  return `Section ${pageForId(id).section} of 6: The section`;
}

function partsFor(type: string, name: string): { id: string; name: string; label: string; value: string; classes: string }[] | undefined {
  const keys = type === "address" ? ["address_line_one", "city", "postcode", "country"] : type === "date" ? ["day", "month", "year"] : undefined;

  return keys?.map((key) => ({ id: `${name}-${key}`, name: `answers[${name}][${key}]`, label: key, value: "", classes: "" }));
}

function count(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0;
}
