/**
 * The adult own-name journey, end to end against the mock `deed-poll-api`.
 *
 * Three journeys, which is three tests, per `.claude/rules/e2e-testing.md`: a payment that succeeds
 * immediately, a payment that is still pending when the applicant comes back, and a payment that fails
 * and is then retried. The accessibility assertions are inside the walk rather than in
 * a test of their own, which is what gets them onto the summary, the fee page and the confirmation —
 * pages no standalone accessibility test could reach, because they need answers in the session.
 *
 * **Serial, and in one file.** The mock's scenario is one variable in one process, so a spec that sets
 * `payment-failure` changes what a concurrently-running spec's payment does. Playwright's
 * `fullyParallel` gives separate files separate workers, so the only way to keep the two payment paths
 * from colliding is to keep them in one file that does not parallelise.
 */
import { expect, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./accessibility.js";
import { useMockScenario } from "./mock-api.js";
import { signIn } from "./sign-in.js";
import { payAndReturn, REFERENCE_PATTERN, submitFromCheckAnswers, walkToCheckAnswers } from "./walk-journey.js";

test.describe.configure({ mode: "serial" });

/** 20 pages, each with an axe scan, is well past the 30-second default. */
const JOURNEY_TIMEOUT_MS = 240_000;

test.describe("Adult own-name deed poll journey", () => {
  test("should take an application from the first question to a paid confirmation", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await signIn(page);
    await expectWelshIsOffered(page);

    await walkToCheckAnswers(page);
    await submitFromCheckAnswers(page);
    await payAndReturn(page);

    await expect(page).toHaveURL("/confirmation");
    expect(await confirmedReference(page)).toMatch(REFERENCE_PATTERN);

    // The journey is CLOSED once the application is filed. A Back, a bookmark or a hand-typed question
    // page cannot reopen the answers to be edited into something the API was never told.
    await page.goto("/ajnewname");
    await expect(page).toHaveURL("/confirmation");

    // …and there is a way OUT of that closure, or the browser is locked to one application until the idle
    // timeout expires — no use to a representative filing for a second client, or to the next person on a
    // shared machine.
    await page.getByRole("button", { name: "Make another application", exact: true }).click();
    await expect(page).toHaveURL("/journeytype");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Are you changing the name of an adult or a minor?");
  });

  test("should hold an applicant on the checking page while the payment is still pending", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    // `pending` on the first status check, `success` on the second — the only way to reach the holding
    // page. Before this test the fixture built for it was referenced nowhere, so the one page of the
    // payment leg carrying a timed auto-refresh had never been rendered in a browser.
    await useMockScenario("payment-success");

    await walkToCheckAnswers(page);
    await submitFromCheckAnswers(page);
    await payAndReturn(page);

    await expect(page).toHaveURL("/payment-pending");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("We are checking your payment");
    await expect(page.getByText("This page will check again automatically.")).toBeVisible();

    // The auto-refresh is aborted for the duration of the scan, which otherwise takes longer than the
    // five seconds the page waits — the page would navigate out from under axe. Installed after arrival
    // so it does not also block the arrival, which is the same URL.
    await page.route("**/payment-return", (route) => route.abort());
    await expect(page.locator('meta[http-equiv="refresh"]')).toHaveCount(1);
    // `meta-refresh` is the one WCAG rule this service knowingly fails, and only here — see
    // `docs/conformance.md`, and the reasoning in `pages/(payment)/payment-pending.ts`.
    await expectNoAccessibilityViolations(page, "/payment-pending", ["meta-refresh"]);
    await page.unroute("**/payment-return");

    // The manual link, because the page must work with the refresh ignored or blocked — which is the
    // whole basis on which the refresh is considered tolerable.
    await page.getByRole("link", { name: "Check your payment again", exact: true }).click();

    await expect(page).toHaveURL("/confirmation");
    expect(await confirmedReference(page)).toMatch(REFERENCE_PATTERN);
  });

  test("should let an applicant whose payment failed pay again on the same application", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("payment-failure");

    await walkToCheckAnswers(page);
    await submitFromCheckAnswers(page);
    await payAndReturn(page);

    // The retry page, reached because the API said the payment failed — not because the card page said so.
    await expect(page).toHaveURL("/payment-failed");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your payment was not completed");
    await expect(page.getByText("Your application has been sent and is waiting for payment.")).toBeVisible();
    await expectNoAccessibilityViolations(page, "/payment-failed");

    // The application already has its reference: the submission stood, only the payment failed. A retry
    // that allocated a second reference would leave the applicant quoting a number nobody has.
    const referenceOnRetryPage = await applicationReference(page);
    expect(referenceOnRetryPage).toMatch(REFERENCE_PATTERN);

    await useMockScenario("happy-path");
    // A `govukButton` with an `href`, so it is an anchor presented as a button — role button, not link.
    await page.getByRole("button", { name: "Try the payment again", exact: true }).click();
    await payAndReturn(page);

    await expect(page).toHaveURL("/confirmation");
    expect(await confirmedReference(page)).toBe(referenceOnRetryPage);
  });

  test("should tell a citizen the api cannot take a payment, and that their answers are saved", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await walkToCheckAnswers(page);
    // After the walk, because every page the walk saves goes to the api too.
    await useMockScenario("api-unavailable");
    await page.getByRole("button", { name: "Submit", exact: true }).click();

    await expect(page).toHaveURL("/payment-unavailable");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sorry, you cannot pay at the moment");
    await expectNoAccessibilityViolations(page, "/payment-unavailable");

    // No pages route here except a paid draft the api refuses to submit, which the mock cannot be put into, so the
    // problem page is visited directly. It reads nothing from the session.
    await page.goto("/payment-problem");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sorry, there is a problem with your application");
    await expectNoAccessibilityViolations(page, "/payment-problem");
    await useMockScenario("happy-path");
  });
});

/**
 * The reference in the confirmation panel.
 *
 * Read from the panel rather than from anywhere in the page, because the panel is the thing that vouches
 * for the application: text matching the pattern elsewhere on the page would not.
 */
async function confirmedReference(page: Page): Promise<string> {
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Application complete");
  await expect(page.getByText("We have received your application and your payment.")).toBeVisible();
  await expectNoAccessibilityViolations(page, "/confirmation");

  const panel = page.locator(".govuk-panel--confirmation");
  await expect(panel).toBeVisible();

  return (await panel.locator("strong").innerText()).trim();
}

/** The reference the retry page quotes, pulled out of its sentence. */
async function applicationReference(page: Page): Promise<string> {
  const sentence = await page.getByText(/^Your application reference is /).innerText();

  return sentence
    .replace(/^Your application reference is /, "")
    .replace(/\.$/, "")
    .trim();
}

/**
 * The entry page is offered in Welsh with the same question in it.
 *
 * Asserted on the journey rather than in a language test of its own, because what matters is not that a
 * toggle exists — `welsh-language.spec.ts` covers that — but that a journey page carries real `cy` copy.
 * Every page ships `en` and `cy` from the moment it is created, and the first page is where a page that
 * forgot would show up.
 */
async function expectWelshIsOffered(page: Page): Promise<void> {
  const languageToggle = page.locator(".language");

  await languageToggle.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A ydych yn newid enw oedolyn neu blentyn dan oed?");

  await languageToggle.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Are you changing the name of an adult or a minor?");
}
