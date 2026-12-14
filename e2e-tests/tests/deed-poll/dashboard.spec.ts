/**
 * A citizen with applications lands on "Your applications" (plan `docs/plans/20261214-citizen-3b-dashboard.md`, Task 5).
 *
 * Serial for the reason `adult-own-name.spec.ts` gives: the mock `deed-poll-api` is shared, and each test resets it.
 * The applications are seeded in the mock before signing in, so the sign-in's own list call is what hands them to the
 * citizen, as the api would list applications made in an earlier visit.
 */
import { expect, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./accessibility.js";
import { forgetMockApplications, type MockSeedName, seedMockApplications, useMockScenario } from "./mock-api.js";
import { CITIZEN } from "./sign-in.js";

test.describe.configure({ mode: "serial" });

test.describe("Your applications", () => {
  test.beforeEach(async () => {
    await forgetMockApplications();
    await useMockScenario("happy-path");
  });

  test("should land a citizen with applications on Your applications, continue one draft, delete another, and offer no delete for a paid draft", async ({
    page
  }) => {
    // Listed newest first, so the last seeded is the first card.
    await signInWith(page, ["received", "paid-draft", "untitled-draft", "draft"]);

    await expect(page).toHaveURL("/applications");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your applications");
    await expect(page.locator(".govuk-summary-card__title")).toHaveText(["Alex Sam Taylor", "New application", "Jordan Lee", "Morgan Cedar"]);
    await expect(card(page, "Alex Sam Taylor").locator(".govuk-tag")).toHaveText("In progress");

    const paid = card(page, "Jordan Lee");
    await expect(paid.getByText("You've paid. Continue to send your application.")).toBeVisible();
    await expect(paid.getByRole("button", { name: "Continue Jordan Lee" })).toBeVisible();
    await expect(paid.getByRole("link", { name: /Delete/ })).toHaveCount(0);

    const received = card(page, "Morgan Cedar");
    await expect(received.locator(".govuk-tag")).toHaveText("Received");
    await expect(received.getByText("Reference")).toBeVisible();
    await expect(received.getByRole("button")).toHaveCount(0);
    await expect(received.getByRole("link", { name: /Delete/ })).toHaveCount(0);
    await expectNoAccessibilityViolations(page, "/applications");

    // Delete the untitled draft.
    await card(page, "New application").getByRole("link", { name: "Delete New application" }).click();
    await expect(page).toHaveURL(/\/applications\/[^/]+\/delete$/);
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Are you sure you want to delete this application?");
    await expectNoAccessibilityViolations(page, "/applications/{id}/delete");
    await page.getByRole("button", { name: "Yes, delete it" }).click();

    await expect(page).toHaveURL("/applications?deleted=1");
    await expect(page.getByText("Application deleted")).toBeVisible();
    await expect(page.locator(".govuk-summary-card__title")).toHaveText(["Alex Sam Taylor", "Jordan Lee", "Morgan Cedar"]);
    await expectNoAccessibilityViolations(page, "/applications after a delete");

    // Continue the other, from the header link as a citizen part-way through a journey would come back.
    await page.getByRole("navigation").getByRole("link", { name: "Your applications" }).click();
    await card(page, "Alex Sam Taylor").getByRole("button", { name: "Continue Alex Sam Taylor" }).click();

    await expect(page).toHaveURL("/ajyourself");
    await page.goto("/ajnewname");
    await expect(page.getByLabel("Applicant's new forenames")).toHaveValue("Alex");
  });
});

function card(page: Page, title: string) {
  return page.locator(".govuk-summary-card").filter({ has: page.locator(".govuk-summary-card__title", { hasText: title }) });
}

/** Seed `applications`, then sign in through the eligibility check, as a returning citizen arrives. */
async function signInWith(page: Page, applications: MockSeedName[]): Promise<void> {
  await seedMockApplications(applications);
  await page.goto("/");
  await expect(page).toHaveURL(/\/eligibility$/);
  await page.getByRole("radio", { name: "British citizen", exact: true }).check();
  await page.getByRole("button", { name: "Continue" }).click();

  await page.locator("#username").fill(CITIZEN.email);
  await page.locator("#password").fill(CITIZEN.password);
  await page.locator('button[name="save"]').click();
}
