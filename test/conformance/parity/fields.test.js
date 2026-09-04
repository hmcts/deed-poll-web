// fields.test.js — PARITY layer 1b
// Run: HARNESS_BASE_URL=http://localhost:3100 node --test --test-force-exit test/conformance/parity/fields.test.js
//
// Asks: does every field the spec records actually exist, with the right input type?
// 43 generated tests, one per field row in journey-map.md §4-§6.
//
// Field names are matched by SUFFIX, not exact string, because MoJ Forms wraps them as
// `answers[fieldname]` and a rebuild may use a different envelope (`data[fieldname]`,
// or the bare name). What must not change is the field identity.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const { parseFields, parsePages } = require('../spec/parse-journey-map');
const { route, isPorted } = require('../map');
const { Session, probe, BASE_URL } = require('../client');

const FIELDS = parseFields();
const PAGE_BY_SLUG = new Map(parsePages().map(p => [p.slug, p]));
let targetUp = false;

// Which HTML controls legitimately satisfy each spec component type.
// `address` and `date` are composite: MoJ Forms renders them as several text inputs.
const TYPE_EXPECTATIONS = {
  text: { selector: 'input[type="text"], input:not([type])', composite: false },
  email: { selector: 'input[type="email"], input[type="text"]', composite: false },
  number: { selector: 'input[type="number"], input[type="text"], input[type="tel"]', composite: false },
  // Radios must offer a choice: a single radio is a real defect (it cannot be deselected).
  radios: { selector: 'input[type="radio"]', composite: false, multiple: true },
  // Checkboxes must NOT require 2+. Every declaration in this service is a legitimate
  // single-checkbox consent (/ajconsent, /onbehalfofminordeclaration).
  checkboxes: { selector: 'input[type="checkbox"]', composite: false, multiple: false },
  multiupload: { selector: 'input[type="file"]', composite: false },
  address: { selector: 'input', composite: true, minParts: 4 },
  date: { selector: 'input', composite: true, minParts: 3 },
};

before(async () => {
  const result = await probe(BASE_URL);
  targetUp = result.up;
  if (!targetUp) console.error(`\n  Target not reachable at ${BASE_URL}\n`);
});

/** Find controls whose name contains the spec field name. */
function controlsFor($, fieldName, selector) {
  return $(selector).filter((_, el) => {
    const name = $(el).attr('name') || '';
    const id = $(el).attr('id') || '';
    return name.includes(fieldName) || id.includes(fieldName.replace(/_/g, '-'));
  });
}

describe(`Parity: fields present (${BASE_URL})`, () => {
  let n = 0;

  for (const field of FIELDS) {
    n += 1;
    const idx = n;

    if (!isPorted(field.slug)) {
      it(`F-${idx}: ${field.name} on documented non-port ${field.slug} (skipped)`, () => {
        assert.ok(true);
      });
      continue;
    }

    const target = route(field.slug);
    const expectation = TYPE_EXPECTATIONS[field.type];

    it(`F-${idx}: ${target} has ${field.name} (${field.type})`, async () => {
      assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
      assert.ok(
        expectation,
        `spec type "${field.type}" for ${field.name} is not a known component type. ` +
          'Add it to TYPE_EXPECTATIONS if the spec has grown a new component.',
      );

      const session = new Session();
      const res = await session.get(target);
      assert.equal(res.status, 200, `${target} returned ${res.status}`);

      const found = controlsFor(res.$, field.name, expectation.selector);
      assert.ok(
        found.length > 0,
        `${target}: no ${field.type} control matching "${field.name}".\n` +
          `   spec row: ${field.row.trim()}`,
      );

      if (expectation.composite) {
        assert.ok(
          found.length >= expectation.minParts,
          `${target}: ${field.name} is a ${field.type} and should render at least ` +
            `${expectation.minParts} inputs; found ${found.length}`,
        );
      }
      if (expectation.multiple) {
        assert.ok(
          found.length >= 2,
          `${target}: ${field.name} is ${field.type} and needs 2+ options; found ${found.length}`,
        );
      }
    });
  }
});

describe('Parity: page composition matches spec page type', () => {
  for (const page of parsePages()) {
    if (!isPorted(page.slug)) continue;
    const target = route(page.slug);
    const fieldsOnPage = FIELDS.filter(f => f.slug === page.slug);

    it(`C-${page.n}: ${target} is a ${page.pageType} with ${fieldsOnPage.length} spec field(s)`, async () => {
      assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
      const session = new Session();
      const res = await session.get(target);
      assert.equal(res.status, 200);

      if (page.pageType === 'content') {
        assert.equal(
          fieldsOnPage.length,
          0,
          `${target} is a content page but the spec lists fields for it`,
        );
        return;
      }
      if (page.pageType === 'checkanswers') {
        const rows = res.$('.govuk-summary-list__key, dt').length;
        assert.ok(rows > 0, `${target} is a check-answers page but shows no summary rows`);
        return;
      }
      assert.ok(
        fieldsOnPage.length > 0,
        `${target} is a ${page.pageType} but the spec records no fields — spec bug?`,
      );
    });
  }
});
