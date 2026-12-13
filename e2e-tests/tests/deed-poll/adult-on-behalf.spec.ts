/**
 * The adult journey on its on-behalf branch: `/ajyourself` → `/consentlettertolodgeonbehalfofanadult` →
 * `/legalrepresentative` → `/ajnewname` → …,
 * end to end against the mock `deed-poll-api` (`docs/plans/20261213-representative-branches.md`).
 *
 * Like the own-name walk, it holds evidence nothing can store yet, so it stops at check your answers
 * (`docs/plans/completed/20261213-upload-evidence-gate.md`). What this spec adds is the branch's own pages, their back
 * links, and the "Your details" answers surviving to the summary.
 *
 * **Serial.** The mock's scenario is one variable in one process, shared with every other spec that sets it.
 */
import { expect, test } from "@playwright/test";
import { useMockScenario } from "./mock-api.js";
import { expectStoppedAtCheckAnswers, walkToCheckAnswers } from "./walk-journey.js";

test.describe.configure({ mode: "serial" });

/** 20-odd pages, each with an axe scan, is well past the 30-second default. */
const JOURNEY_TIMEOUT_MS = 240_000;

test.describe("Adult on-behalf deed poll journey", () => {
  test("should take an application to check your answers and stop there, because its evidence cannot be stored", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await walkToCheckAnswers(page, "on-behalf");

    await expectStoppedAtCheckAnswers(page);
    await expect(page.getByRole("heading", { level: 2, name: "Your details" })).toBeVisible();
    await expect(page.getByText("Jordan Lee", { exact: true })).toBeVisible();
    await expect(page.getByText("jordan.lee@example.com", { exact: true })).toBeVisible();
    await expect(page.getByText("consent-letter.pdf", { exact: true })).toBeVisible();
  });
});
