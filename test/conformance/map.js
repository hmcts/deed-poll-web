// map.js
// The ONLY place that records intentional divergence between the captured spec and a build.
//
// Modelled on DEEDPOLL_MAP in power_app_nest/test/conformance/schema.conformance.spec.ts:
//   'spec key': 'impl key'  → ported, possibly renamed
//   'spec key': null        → conscious NON-port, with a reason
//
// A spec page with no entry here fails BY NAME in the parity suite, so a new page in
// journey-map.md cannot be quietly ignored. That is the point: absence is a failure,
// not a default.
//
// Default is identity (the rebuild keeps the MoJ slugs). Override per build target by
// setting HARNESS_MAP to a JSON file path.

const fs = require('node:fs');
const { parsePages } = require('./spec/parse-journey-map');

/**
 * Divergences the redesign documents call for. These are the slugs a *good* rebuild is
 * expected NOT to serve at the original path.
 *
 * Note both nationality pages are forked rather than reused: minor-journey-nationality-redesign.md
 * §4.1 establishes that minor-specific copy cannot live on shared `aj*` page objects.
 */
const REDESIGN_DIVERGENCES = {
  // Adult path keeps /ajnationality; the minor path gets its own forked page.
  // The parity suite checks the adult route; MIN-1 checks the minor fork exists.
  '/ajnationalityact': {
    to: '/ajnationalityact',
    note:
      'Retained for the adult path but its content changes substantially (NAT-1..NAT-8). ' +
      'The minor path must NOT reach this page — see MIN-1, MIN-2.',
  },
};

function identityMap() {
  const map = {};
  for (const page of parsePages()) map[page.slug] = page.slug;
  return map;
}

function load() {
  const base = identityMap();
  const override = process.env.HARNESS_MAP;
  if (!override) return base;
  if (!fs.existsSync(override)) {
    throw new Error(`HARNESS_MAP points at a missing file: ${override}`);
  }
  const custom = JSON.parse(fs.readFileSync(override, 'utf8'));
  // Reject unknown keys loudly: a typo in the override would otherwise silently
  // leave the original slug in place and the divergence would go unmeasured.
  for (const key of Object.keys(custom)) {
    if (!(key in base)) {
      throw new Error(
        `HARNESS_MAP key "${key}" is not a slug in journey-map.md §3. ` +
          'Fix the typo, or add the page to the spec first.',
      );
    }
  }
  return { ...base, ...custom };
}

const MAP = load();

/** Route for a spec slug, or null if consciously not ported. Throws if unmapped. */
function route(slug) {
  if (!(slug in MAP)) {
    throw new Error(
      `No mapping for spec page ${slug}. Every page in journey-map.md §3 must be either ` +
        'mapped to a route or explicitly set to null in HARNESS_MAP with a reason.',
    );
  }
  return MAP[slug];
}

function isPorted(slug) {
  return route(slug) !== null;
}

module.exports = { MAP, route, isPorted, REDESIGN_DIVERGENCES };
