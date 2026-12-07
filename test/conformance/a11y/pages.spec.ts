// pages.spec.ts — ACCESSIBILITY layer 3
// Run: npm run test:conformance:a11y
//      HARNESS_BASE_URL=http://localhost:3100 npx playwright test test/conformance/a11y
//
// WCAG 2.2 AA via axe-core, one generated test per page in journey-map.md §3.
//
// This retires the deferred placeholder at test/feature_hub-landing.test.js:244
// (`it.skip('LP-13: WCAG 2.2 AA — no axe violations (browser test required)')`), which had
// been pointing at browser-based checks that were never written. WCAG 2.2 AA is a stated
// requirement in src/main/views/partials/system-spec/system-spec.html, so until now the
// repo asserted a standard it never measured.
//
// Run against fixtures first to establish the captured service's baseline — that tells you
// which violations a rebuild inherits versus introduces.

import { test, expect } from '@playwright/test';
import AxeBuilder from '@axe-core/playwright';

// eslint-disable-next-line @typescript-eslint/no-var-requires
const { parsePages } = require('../spec/parse-journey-map');
// eslint-disable-next-line @typescript-eslint/no-var-requires
const { route, isPorted } = require('../map');

type SpecPage = { n: number; slug: string; title: string; pageType: string };

const PAGES: SpecPage[] = parsePages();

const WCAG_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

// The rebuild needs a signed-in citizen for every journey page (deed-poll-web
// docs/plans/20261201-citizen-sign-in.md); the captured fixtures on :3100 need nothing. Signs in
// through the IDAM simulator as e2e-tests/tests/deed-poll/sign-in.ts does.
const SIGNS_IN = !(process.env.HARNESS_BASE_URL || 'http://localhost:3100').includes(':3100') && process.env.HARNESS_SIGN_IN !== 'false';

test.beforeEach(async ({ page: p }) => {
  if (!SIGNS_IN) return;
  await p.goto('/login?returnTo=%2Fjourneytype');
  await p.locator('#username').fill(process.env.HARNESS_CITIZEN_EMAIL || 'citizen@example.com');
  await p.locator('#password').fill(process.env.HARNESS_CITIZEN_PASSWORD || 'Pa55word11');
  await p.locator('button[name="save"]').click();
  await p.waitForURL((url) => url.pathname === '/journeytype');
});

for (const page of PAGES) {
  if (!isPorted(page.slug)) {
    test.skip(`A-${page.n}: ${page.slug} is a documented non-port`, () => {});
    continue;
  }

  const target = route(page.slug);

  test(`A-${page.n}: ${target} has no WCAG 2.2 AA violations`, async ({ page: p }) => {
    const res = await p.goto(target, { waitUntil: 'domcontentloaded' });
    expect(res?.status(), `${target} did not serve`).toBeLessThan(400);

    const results = await new AxeBuilder({ page: p }).withTags(WCAG_TAGS).analyze();

    // Report every violation with its rule id and the offending selectors, so a failure is
    // actionable without re-running axe by hand.
    const summary = results.violations.map(v => ({
      id: v.id,
      impact: v.impact,
      help: v.help,
      nodes: v.nodes.map(n => n.target.join(' ')).slice(0, 5),
    }));

    expect(
      summary,
      `${target} — ${summary.length} violation(s):\n${JSON.stringify(summary, null, 2)}`,
    ).toEqual([]);
  });
}

test('A-nav: every page exposes a main landmark and a page title', async ({ page: p }) => {
  // Cheap structural checks that axe does not always flag but GOV.UK requires.
  const failures: string[] = [];
  for (const spec of PAGES) {
    if (!isPorted(spec.slug)) continue;
    const target = route(spec.slug);
    const res = await p.goto(target, { waitUntil: 'domcontentloaded' });
    if (!res || res.status() >= 400) continue;

    const main = await p.locator('main, [role="main"]').count();
    if (main === 0) failures.push(`${target}: no <main> landmark`);

    const title = (await p.title()).trim();
    if (!title) failures.push(`${target}: empty <title>`);

    const h1 = await p.locator('h1').count();
    if (h1 !== 1) failures.push(`${target}: expected exactly one <h1>, found ${h1}`);
  }
  expect(failures, failures.join('\n')).toEqual([]);
});
