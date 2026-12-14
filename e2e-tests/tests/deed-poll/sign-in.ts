/**
 * Sign in as the seeded citizen, through the public eligibility check, as a citizen arriving from GOV.UK does.
 *
 * Per test, never one shared storage state: each journey drives one shared mock, and a shared session would carry
 * one test's answers into the next (plan `docs/plans/20261201-citizen-sign-in.md`, Task 8).
 *
 * The IDAM simulator's own login form, from `rse-idam-simulator:local` on 5556, which deed-poll-admin's
 * `docker-compose.yml` runs; `global-setup.ts` seeds the citizen.
 */
import { expect, type Page } from "@playwright/test";
import { forgetMockApplications } from "./mock-api.js";

export const CITIZEN = {
  email: process.env.E2E_CITIZEN_EMAIL ?? "citizen@example.com",
  password: process.env.E2E_CITIZEN_PASSWORD ?? "Pa55word11"
};

export async function signIn(page: Page, nationality = "British citizen"): Promise<void> {
  // Every test signs in as the same citizen, and a citizen with any application lands on "Your applications" (plan
  // `20261214-citizen-3b-dashboard.md`, decision 4). An application left by an earlier test would send this one
  // there instead of the first question.
  await forgetMockApplications();
  await page.goto("/");
  // Already signed in, earlier in the same test: `/` goes to Your applications, so carry on to the first question.
  if (new URL(page.url()).pathname === "/applications") {
    await page.goto("/journeytype");
    return;
  }
  await expect(page).toHaveURL(/\/eligibility$/);
  await page.getByRole("radio", { name: nationality, exact: true }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.locator("#username").fill(CITIZEN.email);
  await page.locator("#password").fill(CITIZEN.password);
  await page.locator('button[name="save"]').click();

  await expect(page).toHaveURL(/\/journeytype$/);
}
