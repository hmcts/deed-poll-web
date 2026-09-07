// pages.test.js — PARITY layer 1a
// Run: HARNESS_BASE_URL=http://localhost:3100 node --test --test-force-exit test/conformance/parity/pages.test.js
//
// Asks: did we rebuild every page? One generated test per row of journey-map.md §3, so a
// page added to the spec becomes a test automatically and a page missing from the build
// fails BY NAME.
//
// Parity is deliberately blind to quality — it does not care whether a page is any good,
// only whether it exists and is titled as the spec says. Improvements are measured
// separately in ../improvements/.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const { parsePages } = require('../spec/parse-journey-map');
const { route, isPorted } = require('../map');
const { Session, probe, h1, BASE_URL } = require('../client');

const PAGES = parsePages();
let targetUp = false;

before(async () => {
  const result = await probe(BASE_URL);
  targetUp = result.up;
  if (!targetUp) {
    console.error(`\n  Target not reachable at ${BASE_URL} — every test below will fail.`);
    console.error('  Start a target, or run fixture mode:');
    console.error('    node test/conformance/fixtures/server.js --port 3100\n');
  }
});

describe(`Parity: pages reachable (${BASE_URL})`, () => {
  for (const page of PAGES) {
    const ported = isPorted(page.slug);
    const target = ported ? route(page.slug) : null;

    if (!ported) {
      // A conscious non-port still gets a test, so the count never silently drops and
      // the reason stays visible in the output.
      it(`P-${page.n}: ${page.slug} is a documented non-port (skipped)`, () => {
        assert.ok(true);
      });
      continue;
    }

    it(`P-${page.n}: ${target} is reachable`, async () => {
      assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
      const session = new Session();
      const res = await session.get(target);
      assert.equal(
        res.status,
        200,
        `${target} returned ${res.status}; spec §3 row ${page.n} expects a page here`,
      );
    });

    it(`P-${page.n}h: ${target} is headed "${page.title}"`, async () => {
      assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
      const session = new Session();
      const res = await session.get(target);
      assert.equal(res.status, 200, `${target} returned ${res.status}`);

      const actual = h1(res.$);
      // Compare loosely: the spec records the captured wording, and a rebuild may
      // legitimately improve copy. A missing h1 is always a failure; a differing one is
      // reported so the divergence is visible rather than hidden.
      assert.ok(actual.length > 0, `${target} has no <h1>`);
      if (normalise(actual) !== normalise(page.title)) {
        assert.fail(
          `${target} <h1> differs from spec.\n    spec: "${page.title}"\n   build: "${actual}"\n` +
            '   If intentional (e.g. a redesign relabel), record it in map.js or the improvements suite.',
        );
      }
    });
  }
});

function normalise(s) {
  return s
    .toLowerCase()
    .replace(/[’']/g, "'")
    .replace(/\s+/g, ' ')
    .trim();
}
