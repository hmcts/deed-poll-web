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

  test("should save the page and sign out on Save and sign out, and return a citizen who signs in again to the next unanswered page", async ({
    page
  }) => {
    await signIn(page);
    await answer(page, "/journeytype", async () => page.getByRole("radio", { name: "Adult", exact: true }).check());
    await answer(page, "/ajyourself", async () => page.getByRole("radio", { name: "Yes, I am changing my own name" }).check());
    await expect(page).toHaveURL("/ajnewname");
    await expect(page.getByText(/Your answers are saved until/)).toBeVisible();

    // The page being left is saved too, as Continue would save it.
    await page.getByLabel("Applicant's new forenames").fill("Alex");
    await page.getByLabel("Applicant's new surname").fill("Rivers");
    await page.getByRole("button", { name: "Save and sign out", exact: true }).click();
    // Not asserted to land on `/signed-out`: the local IDAM simulator has no end-session handler, so the redirect there
    // ends on its 404 after the session here has already ended (README, "Services").
    await page.waitForURL((url) => url.pathname === "/o/endSession" && url.searchParams.get("post_logout_redirect_uri")?.endsWith("/signed-out") === true);

    await signInAgain(page);

    // A citizen with a draft lands on "Your applications" (plan `20261214-citizen-3b-dashboard.md`, decision 4), and
    // Continue opens it at the next unanswered page.
    await expect(page).toHaveURL("/applications");
    await page.getByRole("button", { name: "Continue Alex Rivers" }).click();
    await expect(page).toHaveURL("/ajoldname");
    await page.goto("/ajnewname");
    await expect(page.getByLabel("Applicant's new forenames")).toHaveValue("Alex");
    await expect(page.getByLabel("Applicant's new surname")).toHaveValue("Rivers");
  });

  test("should keep a citizen on the page with its errors, still signed in, when Save and sign out finds the page unanswered", async ({ page }) => {
    await signIn(page);
    await answer(page, "/journeytype", async () => page.getByRole("radio", { name: "Adult", exact: true }).check());
    await expect(page).toHaveURL("/ajyourself");

    await page.getByRole("button", { name: "Save and sign out", exact: true }).click();

    await expect(page).toHaveURL("/ajyourself");
    await expect(page.getByRole("alert")).toBeVisible();
    await expect(page.getByRole("navigation").getByRole("button", { name: "Sign out" })).toBeVisible();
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

/** From the public eligibility check, as a returning citizen arrives. */
async function signInAgain(page: Page): Promise<void> {
  await page.goto("/");
  await expect(page).toHaveURL(/\/eligibility$/);
  await page.getByRole("radio", { name: "British citizen", exact: true }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.locator("#username").fill(CITIZEN.email);
  await page.locator("#password").fill(CITIZEN.password);
  await page.locator('button[name="save"]').click();
}
