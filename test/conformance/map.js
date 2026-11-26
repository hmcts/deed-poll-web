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
  // NOT SERVED, by design. An earlier version of this entry mapped the slug to itself and said it was
  // "retained for the adult path but its content changes substantially". That was wrong about the URL:
  // nationality-act-screen-redesign.md §4 is "derive, don't ask", and NAT-1 requires that *no*
  // applicant-facing screen asks the user to select a British Nationality Act section unaided. This
  // page is precisely that screen, so a rebuild that serves it fails NAT-1 by serving it.
  //
  // The section is instead derived from /placeofbirth, /dateofbirth, /parentstatusatbirth,
  // /britishcitizen and /naturalisation, and shown to the applicant on /citizenshipsection (NAT-2)
  // with the "how we worked this out" explanation (NAT-3). Those five pages are built and pass parity.
  //
  // So the five parity assertions against this slug — which check it offers the statutory sections as
  // radios — cannot pass and must not. They are recorded here rather than left failing, because a
  // permanent red that means "correct" is indistinguishable from one that means "unfinished".
  '/ajnationalityact': {
    to: null,
    note:
      'Superseded by the derived-citizenship redesign. NAT-1 forbids asking the applicant to select ' +
      'an Act section unaided, so this screen is not served at all; the derived section is displayed ' +
      'on /citizenshipsection. The minor path must not reach it either — see MIN-1, MIN-2.',
  },
};

function identityMap() {
  const map = {};
  for (const page of parsePages()) map[page.slug] = page.slug;

  // Documented divergences are part of the base map, not an opt-in override: a build that has to be
  // told about its own redesign before it measures correctly is a build whose default reading is wrong.
  for (const [slug, divergence] of Object.entries(REDESIGN_DIVERGENCES)) {
    if (!(slug in map)) {
      // Same reasoning as the HARNESS_MAP check below. A divergence naming a slug the spec does not
      // have is a typo, and silently ignoring it would leave the real slug on identity and the
      // divergence unmeasured.
      throw new Error(
        `REDESIGN_DIVERGENCES names "${slug}", which is not a slug in journey-map.md §3. ` +
          'Fix the typo, or add the page to the spec first.',
      );
    }
    map[slug] = divergence.to;
  }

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
