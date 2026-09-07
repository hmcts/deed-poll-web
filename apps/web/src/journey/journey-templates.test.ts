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
  path.join(HERE, "../../../../libs/express-govuk-starter/src/govuk-frontend/views")
];

/**
 * Pages whose h1 is the page title rather than a field's legend, and so override `page_heading`.
 *
 * Listed here because the distinction is an accessibility rule, not a style: a page asking ONE question
 * must not announce it twice, and a page asking several must not leave the fields headingless.
 */
const OWN_HEADING = new Set(["ajnewname", "ajoldname", "ajuploadsupporting", "ajuploadsupportinginfo", "citizenshipsection", "cannot-use-this-service"]);

const env = nunjucks.configure(VIEW_PATHS, { autoescape: true });

describe("journey templates", () => {
  const ids = [
    "journeytype",
    "ajyourself",
    "ajnewname",
    "ajoldname",
    "applicantsaddress",
    "ajcurrentstatus",
    "ajnationality",
    "naturalisation",
    "placeofbirth",
    "dateofbirth",
    "parentstatusatbirth",
    "britishcitizen",
    "ajconsent",
    "submittersemailaddress",
    "contacttelephonenumber"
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
    });
  }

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
    }))
  };
}

function partsFor(type: string, name: string): { id: string; name: string; label: string; value: string; classes: string }[] | undefined {
  const keys = type === "address" ? ["address_line_one", "city", "postcode", "country"] : type === "date" ? ["day", "month", "year"] : undefined;

  return keys?.map((key) => ({ id: `${name}-${key}`, name: `answers[${name}][${key}]`, label: key, value: "", classes: "" }));
}

function count(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0;
}
