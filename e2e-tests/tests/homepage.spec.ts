import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Service entry point", () => {
  test("should open the eligibility check before sign-in", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL("/eligibility");
    await expect(page.getByRole("heading", { name: "Before you start" })).toBeVisible();
  });

  test("should run accessibility checks", async ({ page }) => {
    await page.goto("/");

    const accessibilityScanResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();

    expect(accessibilityScanResults.violations).toEqual([]);
  });
});
