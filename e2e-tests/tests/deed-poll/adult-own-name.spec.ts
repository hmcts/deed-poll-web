/**
 * The adult own-name journey, end to end against the mock `deed-poll-api`.
 *
 * The walk attaches supporting evidence, which the api stores as each file is attached
 * (`docs/plans/20261214-citizen-5b-web-evidence-uploads.md`), and the citizen pays before the application is
 * submitted (`docs/plans/completed/20261210-govuk-pay-cutover.md`): a payment that succeeds immediately, one that is
 * still pending when the citizen comes back, one that fails and is then retried, and an api that cannot take a
 * payment. The accessibility assertions are inside the walk rather than in a test of their own, which is what gets
 * them onto the summary, the payment pages and the confirmation — pages no standalone accessibility test could
 * reach, because they need a draft in the session.
 *
 * **Serial.** The mock's scenario is one variable in one process, shared with every other spec that sets it.
 */
import { expect, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./accessibility.js";
import { refuseNextUpload, useMockScenario } from "./mock-api.js";
import { signIn } from "./sign-in.js";
import { attach, CHECK_ANSWERS_PATH, expectReadyToSubmit, payAndReturn, REFERENCE_PATTERN, walkToCheckAnswers } from "./walk-journey.js";

test.describe.configure({ mode: "serial" });

/** 20 pages, each with an axe scan, is well past the 30-second default. */
const JOURNEY_TIMEOUT_MS = 240_000;

/** A reference anywhere in a sentence, where `REFERENCE_PATTERN` is anchored to a whole value. */
const REFERENCE_PATTERN_ANYWHERE = /KBDP\d{4}-\d+/;

/** The page's copy for the api's `DOCUMENT_CONTENT` refusal. */
const UNREADABLE_CONTENT_ERROR =
  "The selected file could not be checked. Upload a PDF, JPG, PNG, TIFF or Word (.docx) file that is not password protected.";

test.describe("Adult own-name deed poll journey", () => {
  test("should take an application from the first question to a paid confirmation", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await signIn(page);
    await expectWelshIsOffered(page);

    await walkToCheckAnswers(page);
    await expectReadyToSubmit(page);

    // A file the api refuses is not held, so it neither lists nor blocks: check your answers still offers payment.
    await expectRefusedUploadIsNotHeld(page);
    await page.goto(CHECK_ANSWERS_PATH);
    await expectReadyToSubmit(page);

    await payAndReturn(page);

    await expect(page).toHaveURL("/confirmation");
    expect(await confirmedReference(page)).toMatch(REFERENCE_PATTERN);

    // A reload of the confirmation, or a Back to the return route, neither pays nor submits again.
    await page.reload();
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

  test("should hold a citizen on the checking page while the payment is still pending", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    // `started` until the scenario is switched, which is how the test tells the mock the money went through.
    await useMockScenario("payment-pending");

    await walkToCheckAnswers(page);
    await expectReadyToSubmit(page);
    await payAndReturn(page);

    await expect(page).toHaveURL("/payment-pending");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("We are still checking your payment");
    await expect(page.getByText("Your application has not been sent yet.")).toBeVisible();
    await expect(page.getByText("Do not pay again. This usually takes a few minutes.")).toBeVisible();
    await expect(page.getByText("This page will check again automatically.")).toBeVisible();

    // The auto-refresh is aborted for the duration of the scan, which otherwise takes longer than the
    // seconds the page waits — the page would navigate out from under axe. Installed after arrival so it
    // does not also block the arrival.
    await page.route("**/payment-return/**", (route) => route.abort());
    await expect(page.locator('meta[http-equiv="refresh"]')).toHaveCount(1);
    // `meta-refresh` is the one WCAG rule this service knowingly fails, and only here — see
    // `docs/conformance.md`, and the reasoning in `pages/(payment)/payment-pending.ts`.
    await expectNoAccessibilityViolations(page, "/payment-pending", ["meta-refresh"]);
    await page.unroute("**/payment-return/**");

    // The manual link, because the page must work with the refresh ignored or blocked — which is the
    // whole basis on which the refresh is considered tolerable.
    await useMockScenario("happy-path");
    await page.getByRole("link", { name: "Check again", exact: true }).click();

    await expect(page).toHaveURL("/confirmation");
    expect(await confirmedReference(page)).toMatch(REFERENCE_PATTERN);
  });

  test("should let a citizen whose payment failed pay again on the same draft", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("payment-failure");

    await walkToCheckAnswers(page);
    await expectReadyToSubmit(page);
    await payAndReturn(page);

    // The retry page, reached because the api said the payment failed — not because the card page said so.
    await expect(page).toHaveURL("/payment-failed");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your payment was not taken");
    await expect(page.getByText("You have not been charged. Your answers are saved.")).toBeVisible();
    await expectNoAccessibilityViolations(page, "/payment-failed");

    // Nothing was submitted, so there is no reference to quote yet.
    await expect(page.getByText(REFERENCE_PATTERN_ANYWHERE)).toHaveCount(0);

    await useMockScenario("happy-path");
    await payAndReturn(page, "Try again");

    await expect(page).toHaveURL("/confirmation");
    expect(await confirmedReference(page)).toMatch(REFERENCE_PATTERN);
  });

  test("should tell a citizen the api cannot take a payment, and that their answers are saved", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await walkToCheckAnswers(page);
    await expectReadyToSubmit(page);
    // After the walk, and only the start fails: an api that is down altogether cannot read the draft either, and
    // check your answers says so itself.
    await useMockScenario("payments-unavailable");
    await page.getByRole("button", { name: "Submit", exact: true }).click();

    await expect(page).toHaveURL("/payment-unavailable");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sorry, you cannot pay at the moment");
    await expectNoAccessibilityViolations(page, "/payment-unavailable");
    await useMockScenario("happy-path");

    // Where the return route sends a paid journey whose session holds unstored evidence, or no record of its files.
    // Every file the mock is sent is stored, so no walk reaches it, and it reads nothing from the session.
    await page.goto("/application-not-sent");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your application has not been sent");
    await expect(page.getByText("If you have paid, do not pay again. Contact us and give the date you paid.")).toBeVisible();
    await expectNoAccessibilityViolations(page, "/application-not-sent");

    // No pages route here except a paid draft the api refuses to submit, which the mock cannot be put into, so the
    // problem page is visited directly. It reads nothing from the session.
    await page.goto("/payment-problem");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sorry, there is a problem with your application");
    await expectNoAccessibilityViolations(page, "/payment-problem");
  });
});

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

/**
 * Attach a file the api refuses, and see the page's own copy for the refusal anchored to the input, with the file
 * not listed. The api's `DOCUMENT_CONTENT` is a check this app cannot make first, so it is put on the mock by hand.
 */
async function expectRefusedUploadIsNotHeld(page: Page): Promise<void> {
  await page.goto("/ajuploadsupporting");
  await refuseNextUpload("DOCUMENT_CONTENT");
  await attach(page, "password-protected.pdf");
  await page.getByRole("button", { name: "Upload file", exact: true }).click();

  await expect(page).toHaveURL("/ajuploadsupporting");
  await expect(page.locator(".govuk-error-summary").getByRole("link", { name: UNREADABLE_CONTENT_ERROR })).toHaveAttribute(
    "href",
    "#ajuploadsupporting_multiupload_1"
  );
  await expect(page.getByText("proof-of-citizenship.pdf")).toBeVisible();
  await expect(page.getByText("password-protected.pdf")).toHaveCount(0);
  await expectNoAccessibilityViolations(page, "/ajuploadsupporting");
}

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
