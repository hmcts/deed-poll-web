/**
 * The smoke suite: what `yarn test:smoke` runs after every Jenkins deploy.
 *
 * `sectionDeployToAKS` calls `builder.smokeTest()` unconditionally, with `TEST_URL` pointing at the
 * environment it has just deployed — so everything here has to pass against a real deployment, with no
 * mock `deed-poll-api` on :3200 and no seeded session. That is why the rest of the end-to-end suite is
 * not tagged `@smoke`: the journey specs drive the mock through its control endpoint, and
 * `deed-poll-api` is not deployed. See `docs/PIPELINES.md`.
 *
 * Two tests, deliberately: one that the probes Kubernetes uses agree the pod is healthy, and one that the
 * first question of the journey actually renders. The second is the one that catches a deployment that is
 * up but unusable — it needs Redis (the session is written before the page renders), the properties
 * volume (`SESSION_SECRET` signs the cookie) and the built asset manifest, none of which a probe touches.
 */
import { expect, test } from "@playwright/test";

test.describe("Smoke", { tag: "@smoke" }, () => {
  test("should report readiness and liveness UP", async ({ request }) => {
    // Both bodies are checked as well as the status. The status is now trustworthy — `healthcheck-middleware`
    // used to call `res.json(result).status(...)`, setting it after the response had been sent, so a DOWN
    // check answered 200 (see docs/upstream-fixes.md) — but the body is where the per-check verdict is, and
    // liveness carries no checks at all, so its status alone says nothing.
    for (const path of ["/health/readiness", "/health/liveness"]) {
      const response = await request.get(path);

      expect(response.status(), `${path} should answer 200`).toBe(200);
      expect(await response.json(), `${path} should report UP`).toMatchObject({ status: "UP" });
    }
  });

  test("should send a visitor from GOV.UK's Start now to the eligibility check", async ({ page }) => {
    await page.goto("/");

    await expect(page).toHaveURL(/\/eligibility$/);
    await expect(page.getByRole("radio", { name: "British citizen", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Continue" })).toBeVisible();
  });

  test("should send a journey page without a session to IDAM, as the deed-poll-web client", async ({ request }) => {
    // No citizen to sign in as after a deploy, so this proves the gate and the IDAM settings, and stops at IDAM.
    const toLogin = await request.get("/journeytype", { maxRedirects: 0 });
    expect(toLogin.status()).toBe(302);
    expect(toLogin.headers().location).toBe(`/login?returnTo=${encodeURIComponent("/journeytype")}`);

    const toIdam = await request.get(toLogin.headers().location ?? "", { maxRedirects: 0 });
    expect(toIdam.status()).toBe(302);
    const authorize = new URL(toIdam.headers().location ?? "");
    expect(authorize.pathname).toMatch(/\/o\/authorize$/);
    expect(authorize.searchParams.get("client_id")).toBe("deed-poll-web");
  });
});
