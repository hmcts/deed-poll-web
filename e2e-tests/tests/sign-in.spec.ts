/**
 * The citizen's way in and out (plan `docs/plans/20261201-citizen-sign-in.md`): the public eligibility check, IDAM
 * sign-in, the answer carried across it, sign-out, and a journey page refused afterwards.
 *
 * The IDAM simulator advertises `endSession` but has no handler for it, as deed-poll-admin's `sign-out.spec.ts`
 * records, so the test checks the redirect to it and then opens `/signed-out` itself.
 */
import { expect, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./deed-poll/accessibility.js";
import { forgetMockApplications } from "./deed-poll/mock-api.js";
import { CITIZEN } from "./deed-poll/sign-in.js";

test("a citizen checks eligibility, signs in, finds their answer kept, and signs out", async ({ page }) => {
  // A citizen with an application lands on "Your applications" rather than the first question (plan
  // `20261214-citizen-3b-dashboard.md`, decision 4), and an earlier spec's drafts belong to this same citizen.
  await forgetMockApplications();
  await page.goto("/");
  await expect(page).toHaveURL("/eligibility");
  await expectNoAccessibilityViolations(page, "/eligibility");

  // Nothing chosen is an error, not a way past the question.
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("link", { name: "Select the nationality of the person whose name is changing" })).toBeVisible();

  // "None of these" warns, and still lets the applicant go on.
  await page.getByRole("radio", { name: "None of these" }).check();
  await page.getByRole("button", { name: "Continue" }).click();
  await expect(page.getByRole("heading", { name: "You may not be able to use this service" })).toBeVisible();
  await expectNoAccessibilityViolations(page, "/eligibility/may-not-be-eligible");
  await page.getByRole("link", { name: "Change your answer" }).click();

  await page.getByRole("radio", { name: "Commonwealth citizen" }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.locator("#username").fill(CITIZEN.email);
  await page.locator("#password").fill(CITIZEN.password);
  await page.locator('button[name="save"]').click();
  await expect(page).toHaveURL("/journeytype");

  // The eligibility answer is suggested on the nationality question, not recorded.
  await page.goto("/ajnationality");
  await expect(page.getByRole("radio", { name: "Commonwealth citizen" })).toBeChecked();

  // One click: the header's "Sign out" is a button that posts, not a link to a page with another button.
  await page.getByRole("navigation").getByRole("button", { name: "Sign out" }).click();
  await expect(page).toHaveURL((url) => url.pathname === "/o/endSession" && url.searchParams.get("post_logout_redirect_uri")?.endsWith("/signed-out") === true);

  await page.goto("/signed-out");
  await expect(page.getByRole("heading", { name: "You have signed out" })).toBeVisible();
  await expect(page.getByText("Your answers are saved.")).toBeVisible();

  // Signed out here, so a journey page sends the browser to sign in again.
  await page.goto("/journeytype");
  await expect(page.locator("#username")).toBeVisible();
});
