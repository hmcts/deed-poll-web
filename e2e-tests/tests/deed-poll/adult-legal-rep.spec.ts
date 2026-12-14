/**
 * The adult journey on its legal-representative branch: `/ajyourself` → `/legalrepresentative` → `/ajnewname` → …,
 * end to end against the mock `deed-poll-api` (`docs/plans/20261213-representative-branches.md`).
 *
 * Like the own-name walk, its evidence is stored by the api as it is attached, so check your answers offers payment;
 * paying is the own-name spec's. What this spec adds is the branch's own pages, their back links, and the
 * "Your details" answers surviving to the summary.
 *
 * **Serial.** The mock's scenario is one variable in one process, shared with every other spec that sets it.
 */
import { expect, test } from "@playwright/test";
import { useMockScenario } from "./mock-api.js";
import { expectReadyToSubmit, walkToCheckAnswers } from "./walk-journey.js";

test.describe.configure({ mode: "serial" });

/** 20-odd pages, each with an axe scan, is well past the 30-second default. */
const JOURNEY_TIMEOUT_MS = 240_000;

test.describe("Adult legal-representative deed poll journey", () => {
  test("should take an application to check your answers with its evidence stored", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await walkToCheckAnswers(page, "legal-rep");

    await expectReadyToSubmit(page);
    await expect(page.getByRole("heading", { level: 2, name: "Your details" })).toBeVisible();
    await expect(page.getByText("Jordan Lee", { exact: true })).toBeVisible();
    await expect(page.getByText("jordan.lee@example.com", { exact: true })).toBeVisible();
  });
});
