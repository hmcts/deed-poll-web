/**
 * The accessibility bar every page of the deed-poll journey is held to, in one place.
 *
 * WCAG 2.2 AA, which is the standard the captured service states in its own system spec. Asserted on
 * every page the journey specs visit rather than in a test of its own, per `.claude/rules/e2e-testing.md`:
 * a separate accessibility test can only ever reach the pages it can navigate to unaided, which excludes
 * every page that needs answers in the session — the summary, the payment pages and the confirmation among
 * them.
 */
import { AxeBuilder } from "@axe-core/playwright";
import { expect, type Page } from "@playwright/test";

const WCAG_TAGS = ["wcag2a", "wcag2aa", "wcag21a", "wcag21aa", "wcag22aa"];

/**
 * Assert this page has no WCAG 2.2 AA violations.
 *
 * `label` names the page in the failure message: the URL alone is not always enough, because the upload
 * page is visited twice — once empty and once with a file attached — and only one of the two renderings
 * may be at fault.
 *
 * `except` switches off named rules for one page. Every use is a KNOWN DIVERGENCE and must be recorded in
 * `docs/conformance.md` with the reason — the point of the parameter is that a deliberate exception is
 * visible at the call site and counted, rather than achieved by not visiting the page.
 */
export async function expectNoAccessibilityViolations(page: Page, label: string, except: string[] = []): Promise<void> {
  const results = await new AxeBuilder({ page })
    .options({
      runOnly: { type: "tag", values: WCAG_TAGS },
      /**
       * `target-size` is axe-core's WCAG 2.5.8 rule, and it ships DISABLED — asking for the `wcag22aa`
       * tag alone runs no rule at all, so a suite that only sets tags reports a clean 2.2 AA pass
       * without having measured the one criterion 2.2 added that this service can fail.
       *
       * Enabled here on purpose. All 25 captured pages fail 24px targets, so passing this is an
       * improvement on the original rather than a regression being held at bay — which is also why it
       * is asserted on the rebuild and not on the fixtures.
       */
      rules: { "target-size": { enabled: true }, ...Object.fromEntries(except.map((rule) => [rule, { enabled: false }])) }
    })
    .analyze();

  // Reduced to rule id and selectors so a failure is actionable from the message alone, without
  // re-running axe by hand against a server that is no longer up.
  const violations = results.violations.map((violation) => ({
    id: violation.id,
    impact: violation.impact,
    help: violation.help,
    nodes: violation.nodes.map((node) => node.target.join(" ")).slice(0, 5)
  }));

  expect(violations, `${label} — ${violations.length} accessibility violation(s):\n${JSON.stringify(violations, null, 2)}`).toEqual([]);
}
