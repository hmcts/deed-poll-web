import { AxeBuilder } from "@axe-core/playwright";
import { expect, test } from "@playwright/test";

test.describe("Service entry point", () => {
  test("should open the first journey question", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL("/journeytype");
    await expect(page.getByRole("heading", { name: "Are you changing the name of an adult or a minor?" })).toBeVisible();
  });

  test("should run accessibility checks", async ({ page }) => {
    await page.goto("/");

    const accessibilityScanResults = await new AxeBuilder({ page }).withTags(["wcag2a", "wcag2aa", "wcag21a", "wcag21aa"]).analyze();

    expect(accessibilityScanResults.violations).toEqual([]);
  });
});
