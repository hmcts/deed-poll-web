// routing.test.js — PARITY layer 1c
// Run: HARNESS_BASE_URL=http://localhost:3100 node --test --test-force-exit test/conformance/parity/routing.test.js
//
// Asks: does the build branch where the spec says it branches? This is the layer that
// catches a rebuild which has every page but wires them together wrongly — the failure
// mode a page-by-page check cannot see.
//
// Edges come from parseEdges(); journey orderings from the CYA change-link sequences,
// which journey-map.md §1 records as the definitive per-branch page order.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const { parseEdges, parseJourneys, parseFields } = require('../spec/parse-journey-map');
const { route, isPorted } = require('../map');
const { Session, probe, optionsFor, BASE_URL } = require('../client');

const EDGES = parseEdges();
const JOURNEYS = parseJourneys();
const FIELDS = parseFields();
let targetUp = false;

before(async () => {
  const result = await probe(BASE_URL);
  targetUp = result.up;
  if (!targetUp) console.error(`\n  Target not reachable at ${BASE_URL}\n`);
});

/** The radio field on a page, used to build the POST body for an edge. */
function radioFieldFor(slug) {
  return FIELDS.find(f => f.slug === slug && f.type === 'radios');
}

/** Resolve the submitted name for a field on a live page (envelope-agnostic). */
async function submittedName(session, target, fieldName) {
  const res = await session.get(target);
  const el = res.$(`input[name*="${fieldName}"]`).first();
  return el.attr('name') || fieldName;
}

/**
 * Plausible values for every OTHER field on the page, so a branching POST is not rejected for
 * unrelated missing answers.
 *
 * Needed because 4 of the 11 edges (E6, E7, E10, E11) sit on `multiplequestions` pages —
 * /parentsdetails has five other required fields alongside its routing radio, and
 * /minorsdateofbirthandstatus has two. Posting the radio alone made a correctly-validating
 * build return 200 with an error summary, which this suite read as a routing failure. The
 * build was right and the harness was wrong: a real user cannot reach the branch without
 * completing the page either.
 *
 * Values are deliberately generic. This suite asserts ROUTING, not validation — I-req-* in the
 * integrity suite owns the empty-POST behaviour.
 */
async function fillOtherFields(session, target, slug, exceptField) {
  const res = await session.get(target);
  const body = {};

  for (const field of FIELDS.filter(f => f.slug === slug && f.name !== exceptField)) {
    if (!field.required) continue;

    if (field.type === 'radios' || field.type === 'checkboxes') {
      // Take the first offered option, whatever it is.
      const first = res.$(`input[name*="${field.name}"]`).first();
      const name = first.attr('name');
      const value = first.attr('value');
      if (name && value) body[name] = value;
      continue;
    }

    // Composites (address, date) submit one input per part; fill every text input the page
    // renders for this field, using its own id to pick a plausible value.
    const inputs = res.$(`input[name*="${field.name}"]`);
    if (inputs.length > 1) {
      inputs.each((_, el) => {
        const name = res.$(el).attr('name');
        const id = res.$(el).attr('id') || '';
        if (!name) return;
        if (/day|month/.test(id)) body[name] = '1';
        else if (/year/.test(id)) body[name] = '2010';
        else if (/postcode/.test(id)) body[name] = 'AA1 1AA';
        else body[name] = 'Test';
      });
      continue;
    }

    const name = inputs.first().attr('name') || `answers[${field.name}]`;
    if (field.type === 'email') body[name] = 'applicant@example.com';
    else if (field.type === 'number') body[name] = '10';
    else if (field.type === 'tel') body[name] = '01632960001';
    else body[name] = 'Test';
  }

  return body;
}

describe(`Parity: branching edges (${BASE_URL})`, () => {
  for (const edge of EDGES) {
    const label = edge.note ? `${edge.answer} — ${edge.note}` : edge.answer;

    it(`${edge.id}: ${edge.from} + "${label}" → ${edge.to}`, async () => {
      assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
      if (!isPorted(edge.from) || !isPorted(edge.to)) {
        // A non-ported endpoint means the edge is intentionally gone; the improvements
        // suite owns whatever replaced it.
        return;
      }

      const from = route(edge.from);
      const to = route(edge.to);
      const session = new Session();

      const field = radioFieldFor(edge.from);
      assert.ok(field, `spec records no radios field on ${edge.from} to drive this edge`);

      const name = await submittedName(session, from, field.name);
      // Fill the page's other required fields, so the POST is not rejected for reasons
      // unrelated to the branch under test. See fillOtherFields().
      const others = await fillOtherFields(session, from, edge.from, field.name);
      const res = await session.postForm(
        from,
        { ...others, [name]: edge.answer },
        { fromPath: from },
      );

      assert.ok(
        res.status >= 300 && res.status < 400,
        `${from} POST returned ${res.status}; expected a redirect to ${to}`,
      );
      const location = (res.location || '').replace(/^https?:\/\/[^/]+/, '');
      assert.equal(
        location.split('?')[0],
        to,
        `${from} + "${edge.answer}" went to "${location}", spec expects "${to}"`,
      );
    });
  }
});

describe('Parity: the option that drives each edge exists', () => {
  // Guards against a build that routes correctly but has renamed or dropped the option
  // label, which would make the edge unreachable for a real user.
  const byPage = new Map();
  for (const edge of EDGES) {
    if (!byPage.has(edge.from)) byPage.set(edge.from, []);
    byPage.get(edge.from).push(edge);
  }

  for (const [slug, edges] of byPage) {
    if (!isPorted(slug)) continue;
    const target = route(slug);

    it(`O-${slug}: offers ${edges.length} spec option(s)`, async () => {
      assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
      const session = new Session();
      const res = await session.get(target);
      assert.equal(res.status, 200);

      const field = radioFieldFor(slug);
      assert.ok(field, `no radios field recorded for ${slug}`);
      const opts = optionsFor(res.$, field.name);
      assert.ok(opts.length > 0, `${target} renders no options for ${field.name}`);

      for (const edge of edges) {
        const present = opts.some(
          o => matches(o.value, edge.answer) || matches(o.label, edge.answer),
        );
        assert.ok(
          present,
          `${target} has no option matching "${edge.answer}" (edge ${edge.id}).\n` +
            `   present: ${opts.map(o => o.value || o.label).join(' | ')}`,
        );
      }
    });
  }
});

describe('Parity: journey orderings are walkable', () => {
  for (const [branch, order] of Object.entries(JOURNEYS)) {
    const portedOrder = order.filter(isPorted);

    it(`J-${branch}: all ${portedOrder.length} pages serve`, async () => {
      assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
      const session = new Session();
      const failures = [];
      for (const slug of portedOrder) {
        const res = await session.get(route(slug));
        if (res.status !== 200) failures.push(`${route(slug)} → ${res.status}`);
      }
      assert.deepEqual(failures, [], `unreachable pages in the ${branch} journey`);
    });
  }
});

function matches(a, b) {
  if (!a) return false;
  const n = s => s.toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
  return n(a) === n(b) || n(a).includes(n(b)) || n(b).includes(n(a));
}
