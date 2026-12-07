/**
 * A citizen leaves part-way and comes back (plan `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, Task 5).
 *
 * Serial and in one file for the reason `adult-own-name.spec.ts` gives: the mock `deed-poll-api` is shared, and the
 * second test resets it.
 */
import { expect, type Page, test } from "@playwright/test";
import { forgetMockApplications, useMockScenario } from "./mock-api.js";
import { CITIZEN, signIn } from "./sign-in.js";

test.describe.configure({ mode: "serial" });

test.describe("Save and return", () => {
  test.beforeEach(async () => {
    await forgetMockApplications();
    await useMockScenario("happy-path");
  });

  test("should return a citizen who signs in again to the next unanswered page with their answers kept", async ({ page }) => {
    await signIn(page);
    await answer(page, "/journeytype", async () => page.getByRole("radio", { name: "Adult", exact: true }).check());
    await answer(page, "/ajyourself", async () => page.getByRole("radio", { name: "Yes, I am changing my own name" }).check());
    await answer(page, "/ajnewname", async () => {
      await page.getByLabel("Applicant's new forenames").fill("Alex");
      await page.getByLabel("Applicant's new surname").fill("Rivers");
    });
    await expect(page).toHaveURL("/ajoldname");
    await expect(page.getByText(/Your answers are saved until/)).toBeVisible();

    await page.getByRole("link", { name: "Sign out" }).click();
    await page.getByRole("button", { name: "Sign out", exact: true }).click();
    // Not asserted to land on `/signed-out`: the local IDAM simulator has no end-session handler, so the redirect there
    // ends on its 404 after the session here has already ended (README, "Services").
    await page.waitForURL((url) => url.pathname !== "/logout");

    await signInAgain(page);

    await expect(page).toHaveURL("/ajoldname");
    await page.goto("/ajnewname");
    await expect(page.getByLabel("Applicant's new forenames")).toHaveValue("Alex");
    await expect(page.getByLabel("Applicant's new surname")).toHaveValue("Rivers");
  });

  test("should say the saved application is no longer available when it has expired", async ({ page }) => {
    await signIn(page);
    await answer(page, "/journeytype", async () => page.getByRole("radio", { name: "Adult", exact: true }).check());
    await expect(page).toHaveURL("/ajyourself");

    await forgetMockApplications();
    await page.goto("/ajyourself");

    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your saved application is no longer available");
    await expect(page.getByRole("button", { name: "Start a new application" })).toBeVisible();
  });
});

async function answer(page: Page, path: string, fill: () => Promise<unknown>): Promise<void> {
  await expect(page).toHaveURL(path);
  await fill();
  await page.getByRole("button", { name: "Continue", exact: true }).click();
}

/** From the public eligibility check, as a returning citizen arrives: the draft, not the eligibility answer, wins. */
async function signInAgain(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page).toHaveURL(/\/eligibility$/);
  await page.getByRole("radio", { name: "British citizen", exact: true }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.locator("#username").fill(CITIZEN.email);
  await page.locator("#password").fill(CITIZEN.password);
  await page.locator('button[name="save"]').click();
}
