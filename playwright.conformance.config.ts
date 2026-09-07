// playwright.conformance.config.ts
// Separate config for the accessibility layer of the conformance harness.
//
// Kept apart from playwright.config.ts (which drives test/e2e against the Express
// prototype on :3000) for the same reason power_app_nest gives the Dataverse harness its
// own Jest project: a spec-vs-build divergence should be visibly its own signal, not mixed
// into the app's own test run.
//
// Unlike the e2e config, this one launches its own target via `webServer`, so it is
// CI-runnable without a manually started server. Default target is FIXTURE MODE, which
// establishes the captured service's accessibility baseline. Override with
// HARNESS_BASE_URL to measure a real build.

import { defineConfig } from '@playwright/test';

const BASE_URL = process.env.HARNESS_BASE_URL || 'http://localhost:3100';
const usingFixtures = BASE_URL.includes(':3100');

export default defineConfig({
  testDir: './test/conformance/a11y',
  timeout: 30000,
  // Accessibility failures are informational on first run; do not retry-mask them.
  retries: 0,
  reporter: [['list'], ['json', { outputFile: 'test/conformance/a11y-results.json' }]],
  use: {
    baseURL: BASE_URL,
    headless: true,
    // An optional escape hatch, not something this container needs: it has chromium-1228 and
    // chromium-1234 under ~/.cache/ms-playwright and the bundled resolver finds them.
    //
    // The comment here used to name chromium-1217 and a /.jbdevcontainer path, inherited from the
    // prototype's JetBrains container. Neither exists here, and following it would have had someone
    // set an override to a browser that is not on disk. Kept because the override is still the right
    // answer wherever the installed @playwright/test expects a build the image does not ship.
    ...(process.env.CHROMIUM_PATH
      ? { launchOptions: { executablePath: process.env.CHROMIUM_PATH } }
      : {}),
  },
  // Only manage the server when pointing at fixture mode. If HARNESS_BASE_URL names a real
  // build, assume the operator started it.
  webServer: usingFixtures
    ? {
        command: 'node test/conformance/fixtures/server.js --port 3100',
        url: 'http://localhost:3100/journeytype',
        reuseExistingServer: true,
        timeout: 20000,
      }
    : undefined,
  projects: [{ name: 'chromium', use: { browserName: 'chromium' } }],
});
