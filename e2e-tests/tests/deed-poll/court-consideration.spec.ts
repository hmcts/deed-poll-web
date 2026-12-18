/**
 * The question for the court and its optional evidence page, end to end against the mock `deed-poll-api`
 * (`docs/plans/20261218-citizen-court-consideration.md`, Task 5).
 *
 * One journey: an adult asks the court not to publish and for something else, is told to explain, uploads evidence,
 * sees the three rows on the summary, then changes the answer to "No, there is nothing else" and sees the text and
 * evidence rows go. Every refusal, the codes saved and the minor's wording are the page and lib tests'; what this adds
 * is the routing, the Back links and the JavaScript exclusive behaviour in a browser.
 *
 * **Serial.** The mock's scenario is one variable in one process, shared with every other spec that sets it.
 */
import { expect, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./accessibility.js";
import { useMockScenario } from "./mock-api.js";
import {
  attach,
  CHECK_ANSWERS_PATH,
  COURT_CONSIDERATION_PATH,
  expectReadyToSubmit,
  NOTHING_FOR_THE_COURT,
  walkFromDeclarationToCheckAnswers,
  walkToCourtConsideration
} from "./walk-journey.js";

test.describe.configure({ mode: "serial" });

/** 20-odd pages, each with an axe scan, is well past the 30-second default. */
const JOURNEY_TIMEOUT_MS = 240_000;

const DOCUMENTS_PATH = "/courtconsiderationdocuments";
const HEADING = "Is there anything you want the court to consider?";
const NON_PUBLICATION = "The applicant does not want their change of name published in The Gazette";
const SOMETHING_ELSE = "Something else";
const TELL_US_MORE = "Tell us more";
const TELL_US_MORE_ERROR = "Tell us what you want the court to consider";
const REQUEST = "I have left an abusive relationship and do not want to be found.";
const EVIDENCE = "police-report.pdf";

const REASONS_ROW = "Anything for the court to consider";
const TEXT_ROW = "What you want the court to consider";
const EVIDENCE_ROW = "Evidence for the court";

test.describe("Court consideration", () => {
  test("should carry a request to the court and its evidence to the summary, and drop both when the answer becomes nothing else", async ({
    page
  }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");
    await walkToCourtConsideration(page);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADING);
    await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveAttribute("href", "/ajuploadsupporting");
    await expectNoAccessibilityViolations(page, COURT_CONSIDERATION_PATH);

    // The page's Welsh is English placeholders awaiting translation, so the check is that it serves in Welsh at all.
    const languageToggle = page.locator(".language");
    await languageToggle.click();
    await expect(page).toHaveURL(`${COURT_CONSIDERATION_PATH}?lng=cy`);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(HEADING);
    await expect(languageToggle).toContainText("English");
    await languageToggle.click();
    await expect(page).toHaveURL(`${COURT_CONSIDERATION_PATH}?lng=en`);

    await page.getByRole("checkbox", { name: NON_PUBLICATION, exact: true }).check();
    await page.getByRole("checkbox", { name: SOMETHING_ELSE, exact: true }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    // The form posts to the current URL, so the language toggle's query string is still on it.
    await expect(page).toHaveURL(`${COURT_CONSIDERATION_PATH}?lng=en`);
    await expect(page.locator(".govuk-error-summary").getByRole("link", { name: TELL_US_MORE_ERROR })).toHaveAttribute(
      "href",
      "#courtconsideration_textarea_1"
    );
    await expectNoAccessibilityViolations(page, COURT_CONSIDERATION_PATH);

    await page.getByLabel(TELL_US_MORE, { exact: true }).fill(REQUEST);
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(page).toHaveURL(DOCUMENTS_PATH);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Upload evidence for your request to the court");
    await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveAttribute("href", COURT_CONSIDERATION_PATH);
    await expectNoAccessibilityViolations(page, DOCUMENTS_PATH);

    await attach(page, EVIDENCE);
    await page.getByRole("button", { name: "Upload file", exact: true }).click();
    await expect(page).toHaveURL(DOCUMENTS_PATH);
    await expect(page.getByText(EVIDENCE)).toBeVisible();
    await expectNoAccessibilityViolations(page, DOCUMENTS_PATH);
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    await walkFromDeclarationToCheckAnswers(page, DOCUMENTS_PATH);

    await expectReadyToSubmit(page);
    for (const text of [REASONS_ROW, TEXT_ROW, EVIDENCE_ROW, REQUEST, EVIDENCE]) {
      await expect(page.getByText(text, { exact: true })).toBeVisible();
    }
    // Both reasons share one summary value, separated by a line break, so neither matches exactly on its own.
    const reasonsValue = page.locator(".govuk-summary-list__row", { hasText: REASONS_ROW }).locator(".govuk-summary-list__value");
    await expect(reasonsValue).toContainText(NON_PUBLICATION);
    await expect(reasonsValue).toContainText(SOMETHING_ELSE);

    await page.getByRole("link", { name: `Change Your answer for ${REASONS_ROW}`, exact: true }).click();
    await expect(page).toHaveURL(`${COURT_CONSIDERATION_PATH}?change=1`);
    await expect(page.getByLabel(TELL_US_MORE, { exact: true })).toHaveValue(REQUEST);

    // GOV.UK's exclusive behaviour unticks the reasons; the server would refuse the pair if it did not.
    await page.getByRole("checkbox", { name: NOTHING_FOR_THE_COURT, exact: true }).check();
    await expect(page.getByRole("checkbox", { name: NON_PUBLICATION, exact: true })).not.toBeChecked();
    await expect(page.getByRole("checkbox", { name: SOMETHING_ELSE, exact: true })).not.toBeChecked();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
    await expectReadyToSubmit(page);
    await expect(page.getByText(NOTHING_FOR_THE_COURT, { exact: true })).toBeVisible();
    for (const text of [TEXT_ROW, EVIDENCE_ROW, REQUEST, EVIDENCE, NON_PUBLICATION]) {
      await expect(page.getByText(text, { exact: true })).toHaveCount(0);
    }
  });
});
