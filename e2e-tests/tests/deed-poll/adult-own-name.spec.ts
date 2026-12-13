/**
 * The adult own-name journey, end to end against the mock `deed-poll-api`.
 *
 * The walk attaches supporting evidence, and nothing stores uploaded evidence yet, so the journey stops at check your
 * answers: no payment is started and nothing is submitted (`docs/plans/20261213-upload-evidence-gate.md`). The payment
 * walks this replaced (a success, a pending payment, a failure and retry, an api that cannot take a payment) come
 * back from git history when real uploads exist. The accessibility assertions are inside the walk rather than in a
 * test of their own, which is what gets them onto the summary — a page no standalone accessibility test could reach,
 * because it needs a draft in the session.
 *
 * **Serial.** The mock's scenario is one variable in one process, shared with every other spec that sets it.
 */
import { expect, type Page, test } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./accessibility.js";
import { useMockScenario } from "./mock-api.js";
import { signIn } from "./sign-in.js";
import { expectStoppedAtCheckAnswers, walkToCheckAnswers } from "./walk-journey.js";

test.describe.configure({ mode: "serial" });

/** 20 pages, each with an axe scan, is well past the 30-second default. */
const JOURNEY_TIMEOUT_MS = 240_000;

test.describe("Adult own-name deed poll journey", () => {
  test("should take an application to check your answers and stop there, because its evidence cannot be stored", async ({ page }) => {
    test.setTimeout(JOURNEY_TIMEOUT_MS);
    await useMockScenario("happy-path");

    await signIn(page);
    await expectWelshIsOffered(page);

    await walkToCheckAnswers(page);
    await expectStoppedAtCheckAnswers(page);

    // A reload still offers no way to pay: the stop is worked out from the draft, not from the request that got here.
    await page.reload();
    await expectStoppedAtCheckAnswers(page);

    // Where the return route sends a paid journey that still holds unstored evidence. It reads nothing from the
    // session, so it is visited directly: the mock cannot put a payment in flight before the gate.
    await page.goto("/application-not-sent");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Your application has not been sent");
    await expect(page.getByText("If you have paid, do not pay again. Contact us and give the date you paid.")).toBeVisible();
    await expectNoAccessibilityViolations(page, "/application-not-sent");

    // No pages route here except a paid draft the api refuses to submit, which the mock cannot be put into, so the
    // problem page is visited directly. It reads nothing from the session.
    await page.goto("/payment-problem");
    await expect(page.getByRole("heading", { level: 1 })).toHaveText("Sorry, there is a problem with your application");
    await expectNoAccessibilityViolations(page, "/payment-problem");
  });
});

/**
 * The entry page is offered in Welsh with the same question in it.
 *
 * Asserted on the journey rather than in a language test of its own, because what matters is not that a
 * toggle exists — `welsh-language.spec.ts` covers that — but that a journey page carries real `cy` copy.
 * Every page ships `en` and `cy` from the moment it is created, and the first page is where a page that
 * forgot would show up.
 */
async function expectWelshIsOffered(page: Page): Promise<void> {
  const languageToggle = page.locator(".language");

  await languageToggle.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("A ydych yn newid enw oedolyn neu blentyn dan oed?");

  await languageToggle.click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Are you changing the name of an adult or a minor?");
}
