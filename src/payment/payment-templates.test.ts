/**
 * Compiles every payment page's template for real, with the GOV.UK macros.
 *
 * The page tests mock `res.render` and assert the view model, so nothing at unit level would otherwise COMPILE a
 * payment `.njk`: a mistyped block, a macro argument gone missing, or a "Try again" that stopped posting would
 * reach a browser untouched by `yarn test`. Asserts structure — one h1 carrying the title, the forms that post, and
 * where they post to. Wording is the page tests' job.
 */
import path from "node:path";
import { fileURLToPath } from "node:url";
import nunjucks from "nunjucks";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const GOVUK_FRONTEND = path.join(fileURLToPath(import.meta.resolve("govuk-frontend")), "..", "..");

const VIEW_PATHS = [
  GOVUK_FRONTEND,
  path.join(HERE, "../pages/(payment)"),
  path.join(HERE, "../pages/(components)"),
  path.join(HERE, "../../libs/express-govuk-starter/src/govuk-frontend/views")
];

/** What the locale middleware merges into every page's locals, reduced to what these templates read. */
const LOCALE_LOCALS = {
  serviceConfig: { contactFormUrl: "https://contact.example/", contactPhone: "0300 000 0000", openingHours: "Monday to Friday" },
  common: { callChargesLink: "https://www.gov.uk/call-charges", findOutAboutCallCharges: "Find out about call charges" }
};

const env = nunjucks.configure(VIEW_PATHS, { autoescape: true });

describe("payment templates", () => {
  it("should render the failed page with one Try again form that posts to /pay with the CSRF field", () => {
    const html = render("payment-failed", { body: "Body", tryAgain: "Try again", tryAgainAction: "/pay" });

    expect(count(html, /<form[^>]*method="post"[^>]*action="\/pay"/gi)).toBe(1);
    expect(html).toContain('name="_csrf"');
  });

  it("should render the pending page's refresh and its Check again link to the draft's return path", () => {
    const html = render("payment-pending", {
      notSent: "Not sent",
      doNotPayAgain: "Do not pay again",
      autoNote: "Auto",
      refreshSeconds: 5,
      checkAgain: "Check again",
      checkAgainHref: "/payment-return/app-1"
    });

    expect(html).toContain('<meta http-equiv="refresh" content="5;url=/payment-return/app-1">');
    expect(html).toContain('href="/payment-return/app-1"');
  });

  it("should stop the pending page's refresh once the allowance is spent", () => {
    const html = render("payment-pending", { refreshSeconds: null, autoNote: null, checkAgain: "Check again", checkAgainHref: "/payment-return/app-1" });

    expect(html).not.toContain('http-equiv="refresh"');
    expect(html).toContain('href="/payment-return/app-1"');
  });

  it("should render no section caption on a payment page, which is outside the journey's sections", () => {
    const html = render("payment-failed", { body: "Body", tryAgain: "Try again", tryAgainAction: "/pay" });

    expect(html).not.toContain("govuk-caption-l");
  });

  it("should render the unavailable page with no form", () => {
    const html = render("payment-unavailable", { body: "Body" });

    expect(count(html, /<form[^>]*method="post"/gi)).toBe(0);
  });

  it("should render the problem page with the service's own contact details", () => {
    const html = render("payment-problem", { body: "Body", sendMessage: "Send us a message", telephone: "Telephone" });

    expect(html).toContain('href="https://contact.example/"');
    expect(html).toContain("0300 000 0000");
  });

  it("should render the not-sent page with the service's own contact details and no form", () => {
    const html = render("application-not-sent", { body: "Body", doNotPayAgain: "Do not pay again", sendMessage: "Send us a message", telephone: "Telephone" });

    expect(html).toContain('href="https://contact.example/"');
    expect(html).toContain("0300 000 0000");
    expect(count(html, /<form[^>]*method="post"/gi)).toBe(0);
  });

  it("should render the confirmation panel with the reference", () => {
    const html = render("confirmation", {
      referenceLabel: "Your reference number",
      reference: "KBDP2026-000123",
      startAgainPath: "/start-again"
    });

    expect(html).toContain("govuk-panel");
    expect(html).toContain("<strong>KBDP2026-000123</strong>");
  });

  for (const id of ["payment-failed", "payment-pending", "payment-unavailable", "payment-problem", "application-not-sent", "confirmation"]) {
    it(`should give ${id} exactly one h1, carrying the title`, () => {
      const html = render(id, { reference: "KBDP2026-000123", checkAgainHref: "/payment-return/app-1" });

      expect(count(html, /<h1[\s>]/gi)).toBe(1);
      expect(/<h1[^>]*>\s*The page title\s*</.test(html)).toBe(true);
    });
  }
});

function render(id: string, model: Record<string, unknown>): string {
  return env.render(`${id}.njk`, { ...LOCALE_LOCALS, title: "The page title", csrfToken: "a-token", ...model });
}

function count(html: string, pattern: RegExp): number {
  return html.match(pattern)?.length ?? 0;
}
