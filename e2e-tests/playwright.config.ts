import { defineConfig, devices } from '@playwright/test';

export default defineConfig({
  testDir: './tests',
  // Seeds the citizen the journey specs sign in as (tests/deed-poll/sign-in.ts).
  globalSetup: './global-setup.ts',
  // One worker, in file order: every journey test signs in as the one seeded citizen against one shared mock, and
  // signing in resets that mock and lands on the citizen's applications, so parallel tests delete and read each
  // other's drafts (plan `20261202-citizen-2c-save-and-return.md`, Task 5: run with --workers=1).
  fullyParallel: false,
  forbidOnly: !!process.env.CI,
  retries: process.env.CI ? 2 : 0,
  workers: 1,
  // `smoke-output/` and the file suffix are both fixed by `YarnBuilder.smokeTest()` in
  // `hmcts/cnp-jenkins-library`, which does `junit testResults: 'smoke-output/**/*result.xml'` and
  // `archiveArtifacts artifacts: 'smoke-output/**'` relative to the repo root. Neither is gated on `CI`,
  // because Jenkins does not set it — gating the reporters on it left the one check a deployed environment
  // gets reporting to the console only, with `allowEmptyResults: true` swallowing the absent report.
  reporter: [[process.env.CI ? 'dot' : 'list'], ['junit', { outputFile: '../smoke-output/smoke-result.xml' }]],
  // Failure screenshots and traces land here so the same `archiveArtifacts` glob picks them up.
  outputDir: '../smoke-output/test-results',
  use: {
    // `TEST_URL` is the single override, and it is load-bearing: `sectionDeployToAKS` sets it to the
    // environment just deployed and then runs `yarn test:smoke`. The template's
    // `EXPRESSJS_MONOREPO_TEMPLATE_WEB_URL` used to be read first here and is referenced nowhere else in
    // the repo — set on an agent it would have outranked `TEST_URL`, pointing the post-deploy gate at the
    // wrong host while still reporting green.
    baseURL: process.env.TEST_URL || 'http://localhost:3000',
    // Not `on-first-retry`: `retries` above is 0 whenever `CI` is unset, which is the case on a Jenkins
    // agent, so that setting would never capture a trace for the post-deploy gate.
    trace: 'retain-on-failure',
    headless: true,
    screenshot: "only-on-failure",
    video: process.env.CI ? 'retain-on-failure' : 'off',
  },
  projects: [
    {
      name: 'chromium',
      use: { ...devices['Desktop Chrome'] },
    },
  ],
  webServer: process.env.TEST_URL ? undefined : {
    command: 'yarn dev:nowatch',
    url: 'http://localhost:3000',
    reuseExistingServer: !process.env.CI,
    timeout: 120 * 1000,
    cwd: '..',
    stdout: 'pipe',
    stderr: 'pipe',
  },
});