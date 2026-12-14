/**
 * The minor journey (`journey-map.md` §5), end to end against the mock `deed-poll-api`
 * (`docs/plans/20261214-citizen-minor-journey.md`, Task 8).
 *
 * Three journeys: an under-16 minor with one parent paying through to the confirmation; a 16- or 17-year-old with a
 * second parent, whose date of birth routes through `/minorsconsentletter`; and a married minor, who exits to
 * `/apply-as-an-adult` and starts again as an adult with nothing carried over. The row set and order of the summary
 * are the journey lib's and the route's tests; what this adds is the routing and the answers surviving in a browser.
 *
 * **Serial.** The mock's scenario is one variable in one process, shared with every other spec that sets it.
 */
import { expect, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./accessibility.js";
import { useMockScenario } from "./mock-api.js";
import {
  expectReadyToSubmit,
  MINOR_CONSENT_LETTER,
  MINOR_NAMES,
  payAndReturn,
  REFERENCE_PATTERN,
  SECOND_PARENT_FORENAMES,
  walkMinorToCheckAnswers,
  walkMinorToMaritalStatus
} from "./walk-journey.js";

test.describe.configure({ mode: "serial" });

/** 20-odd pages, each with an axe scan, is well past the 30-second default. */
const JOURNEY_TIMEOUT_MS = 240_000;

const MINOR_SUMMARY_NAMES = [MINOR_NAMES.parentForenames, MINOR_NAMES.newForenames, MINOR_NAMES.newSurname, MINOR_NAMES.oldSurname];
const APPLY_AS_ADULT_HEADING = "You need to make an adult application";

test.describe("Minor deed poll journey", () => {
  test("should take an under-16 minor's application with one parent to a paid confirmation", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await walkMinorToCheckAnswers(page, { age: "under-16", secondParent: false });

    await expectReadyToSubmit(page, MINOR_SUMMARY_NAMES);
    await expect(page.getByRole("heading", { level: 2, name: "Name of person with parental responsibility" })).toBeVisible();
    await expect(page.getByText("Minor's nationality", { exact: true }).first()).toBeVisible();
    await expect(page.getByText("Minor's letter of consent", { exact: true })).toHaveCount(0);
    await expect(page.getByRole("heading", { level: 2, name: "Additional parent or guardian" })).toHaveCount(0);

    await payAndReturn(page);

    await expect(page).toHaveURL("/confirmation");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Application complete");
    expect((await page.locator(".govuk-panel--confirmation strong").innerText()).trim()).toMatch(REFERENCE_PATTERN);
  });

  test("should route a 16- or 17-year-old with a second parent through the consent letter to a summary ready to submit", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await walkMinorToCheckAnswers(page, { age: "16-or-17", secondParent: true });

    await expectReadyToSubmit(page, [...MINOR_SUMMARY_NAMES, SECOND_PARENT_FORENAMES]);
    await expect(page.getByRole("heading", { level: 2, name: "Additional parent or guardian" })).toBeVisible();
    await expect(page.getByText("Minor's letter of consent", { exact: true })).toBeVisible();
    await expect(page.getByText(MINOR_CONSENT_LETTER, { exact: true })).toBeVisible();
  });

  test("should send a married minor to start an adult application with none of the minor's answers", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");
    await walkMinorToMaritalStatus(page);

    await page.getByRole("radio", { name: "Yes", exact: true }).check();
    await page.getByRole("button", { name: "Continue", exact: true }).click();

    await expect(page).toHaveURL("/apply-as-an-adult");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(APPLY_AS_ADULT_HEADING);
    await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveAttribute("href", "/minorsmaritalstatus");
    await expectNoAccessibilityViolations(page, "/apply-as-an-adult");

    // The page's Welsh is English placeholders awaiting translation, so the check is that it serves in Welsh at all.
    const languageToggle = page.locator(".language");
    await languageToggle.click();
    await expect(page).toHaveURL("/apply-as-an-adult?lng=cy");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(APPLY_AS_ADULT_HEADING);
    await expect(languageToggle).toContainText("English");
    await languageToggle.click();
    await expect(page).toHaveURL("/apply-as-an-adult?lng=en");

    await page.getByRole("button", { name: "Start an adult application", exact: true }).click();

    await expect(page).toHaveURL("/journeytype");
    await expect(page.getByRole("radio", { checked: true })).toHaveCount(0);
  });
});
