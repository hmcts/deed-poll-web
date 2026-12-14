/**
 * The adult journey on its on-behalf branch: `/ajyourself` → `/consentlettertolodgeonbehalfofanadult` →
 * `/legalrepresentative` → `/ajnewname` → …,
 * end to end against the mock `deed-poll-api` (`docs/plans/20261213-representative-branches.md`).
 *
 * Its consent letter and supporting evidence are stored by the api as they are attached
 * (`docs/plans/20261214-citizen-5b-web-evidence-uploads.md`), so it pays and reaches the confirmation. What this spec
 * adds is the branch's own pages, their back links, its second upload page, and the "Your details" answers surviving to
 * the summary.
 *
 * **Serial.** The mock's scenario is one variable in one process, shared with every other spec that sets it.
 */
import { expect, test } from "@playwright/test";
import { useMockScenario } from "./mock-api.js";
import { expectReadyToSubmit, payAndReturn, REFERENCE_PATTERN, walkToCheckAnswers } from "./walk-journey.js";

test.describe.configure({ mode: "serial" });

/** 20-odd pages, each with an axe scan, is well past the 30-second default. */
const JOURNEY_TIMEOUT_MS = 240_000;

test.describe("Adult on-behalf deed poll journey", () => {
  test("should take an application with a stored consent letter to a paid confirmation", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await walkToCheckAnswers(page, "on-behalf");

    await expectReadyToSubmit(page);
    await expect(page.getByRole("heading", { level: 2, name: "Your details" })).toBeVisible();
    await expect(page.getByText("Jordan Lee", { exact: true })).toBeVisible();
    await expect(page.getByText("jordan.lee@example.com", { exact: true })).toBeVisible();
    await expect(page.getByText("consent-letter.pdf", { exact: true })).toBeVisible();

    await payAndReturn(page);

    await expect(page).toHaveURL("/confirmation");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Application complete");
    expect((await page.locator(".govuk-panel--confirmation strong").innerText()).trim()).toMatch(REFERENCE_PATTERN);
  });
});
