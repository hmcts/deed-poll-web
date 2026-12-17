import { expect, test } from "@playwright/test";
import { signIn } from "./deed-poll/sign-in.js";
import { FIRST_PAGE_HEADING, FIRST_PAGE_HEADING_CY } from "./deed-poll/walk-journey.js";

test.describe("Welsh Language Support", () => {
  test("should switch to Welsh and back to English", async ({ page }) => {
    // A journey page, which has its Welsh copy; the pages before sign-in mirror English pending translation.
    await signIn(page);

    await expect(page.getByRole("heading", { level: 1 })).toHaveText(FIRST_PAGE_HEADING);

    const languageToggle = page.locator(".language");
    await expect(languageToggle).toBeVisible();
    await expect(languageToggle).toContainText("Cymraeg");

    await languageToggle.click();

    await expect(page).toHaveURL(/\/journeytype\?lng=cy/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(FIRST_PAGE_HEADING_CY);
    await expect(languageToggle).toContainText("English");

    const cookiesLink = page.locator('.govuk-footer a[href="/cookies"]');
    await expect(cookiesLink).toContainText("Cwcis");

    await languageToggle.click();

    await expect(page).toHaveURL(/\/journeytype\?lng=en/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText(FIRST_PAGE_HEADING);
    await expect(languageToggle).toContainText("Cymraeg");
    await expect(cookiesLink).toContainText("Cookies");
  });
});
