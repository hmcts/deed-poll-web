// spec-guard.test.js
// Run: node --test --test-force-exit test/conformance/spec/spec-guard.test.js
//
// Guards the SPEC PARSERS, not the build. Needs no server and no HARNESS_BASE_URL.
//
// Why hard-coded counts: if someone edits journey-map.md and the number of pages,
// fields, defects or ACs changes, the generated test set silently changes size too —
// a build could appear to pass more while actually being measured less. These
// assertions force a spec change to be a deliberate, reviewed act.
//
// This mirrors the truncation guard in power_app_nest/test/conformance/schema.conformance.spec.ts,
// which asserts a known spec deficiency so that improving the spec trips a test.

const { describe, it } = require('node:test');
const assert = require('node:assert/strict');

const {
  parsePages,
  parseFields,
  parseDefects,
  parseEdges,
  parseJourneys,
  parseUploadRules,
} = require('./parse-journey-map');
const { parseAcceptanceCriteria, parseDoc } = require('./parse-redesign');

// Counts verified against the 57 captures on 2026-08-04.
const EXPECTED = {
  pages: 25,
  fields: 43,
  defects: 12,
  natAcs: 8,
  minAcs: 9,
};

describe('Spec guard — journey-map.md', () => {
  it(`G-1: parses exactly ${EXPECTED.pages} pages`, () => {
    assert.equal(
      parsePages().length,
      EXPECTED.pages,
      'Page count changed. If journey-map.md §3 was edited deliberately, update EXPECTED.pages ' +
        'and confirm the parity suite still covers every page.',
    );
  });

  it(`G-2: parses exactly ${EXPECTED.fields} fields`, () => {
    assert.equal(
      parseFields().length,
      EXPECTED.fields,
      'Field count changed. Note §7 "Capture hygiene" rows look like field rows but are ' +
        'personal-data records — parseFields() deliberately cuts the source at §7.',
    );
  });

  it(`G-3: parses exactly ${EXPECTED.defects} defects with stable ids`, () => {
    const defects = parseDefects();
    assert.equal(defects.length, EXPECTED.defects);
    const ids = defects.map(d => d.id);
    assert.deepEqual(
      ids,
      ['D1', 'D2', 'D3', 'D4', 'D5', 'D6', 'D7', 'D8', 'D9', 'D10', 'D11', 'D12'],
      'Defect ids must be stable and contiguous. Append new defects as D11 onward; never renumber.',
    );
  });

  it('G-4: every page has a slug, a title and a known page type', () => {
    const valid = new Set(['singlequestion', 'multiplequestions', 'content', 'checkanswers']);
    for (const page of parsePages()) {
      assert.ok(page.slug.startsWith('/'), `page ${page.n} slug malformed: ${page.slug}`);
      assert.ok(page.title.length > 0, `page ${page.n} has no title`);
      assert.ok(valid.has(page.pageType), `page ${page.n} unknown type: ${page.pageType}`);
    }
  });

  it('G-5: every field belongs to a page in the inventory', () => {
    const slugs = new Set(parsePages().map(p => p.slug));
    for (const field of parseFields()) {
      assert.ok(
        slugs.has(field.slug),
        `field ${field.name} references ${field.slug}, which is not in the §3 inventory`,
      );
    }
  });

  it('G-6: no field row carries personal data from the captures', () => {
    // Regression guard: parseFields() once returned 47 rows because §7's capture-hygiene
    // table was being read as field specs, leaking a real email address into test names.
    const bad = parseFields().filter(f =>
      /justice\.gov\.uk|@|\d{11}|Peacehaven|Firle/.test(`${f.type} ${f.label}`),
    );
    assert.deepEqual(bad, [], 'field rows must not contain captured personal data');
  });

  it('G-7: upload rules parse to the documented values', () => {
    const rules = parseUploadRules();
    assert.equal(rules.maxSizeBytes, 7340032, '7MB per file');
    assert.equal(rules.maxFiles, 10);
    assert.equal(rules.virusScan, true);
  });

  it('G-8: every edge references pages in the inventory', () => {
    const slugs = new Set(parsePages().map(p => p.slug));
    for (const edge of parseEdges()) {
      assert.ok(slugs.has(edge.from), `edge ${edge.id} from-slug unknown: ${edge.from}`);
      assert.ok(slugs.has(edge.to), `edge ${edge.id} to-slug unknown: ${edge.to}`);
    }
  });

  it('G-9: every journey ordering references pages in the inventory', () => {
    const slugs = new Set(parsePages().map(p => p.slug));
    for (const [branch, order] of Object.entries(parseJourneys())) {
      for (const slug of order) {
        assert.ok(slugs.has(slug), `journey ${branch} references unknown slug ${slug}`);
      }
      assert.equal(order[0], '/journeytype', `journey ${branch} must start at /journeytype`);
      assert.equal(
        order[order.length - 1],
        '/check-answers',
        `journey ${branch} must end at /check-answers`,
      );
    }
  });

  it('G-10: the four journeys together cover every page except conditionals', () => {
    const covered = new Set(Object.values(parseJourneys()).flat());
    const conditional = new Set(['/additionalparentdetails', '/minorsconsentletter']);
    const missing = parsePages()
      .map(p => p.slug)
      .filter(s => !covered.has(s) && !conditional.has(s));
    assert.deepEqual(
      missing,
      [],
      'every page must appear in a journey ordering or be a documented conditional',
    );
  });
});

describe('Spec guard — redesign acceptance criteria', () => {
  it(`G-11: nationality-act redesign declares ${EXPECTED.natAcs} ACs`, () => {
    assert.equal(parseDoc('NAT').length, EXPECTED.natAcs);
  });

  it(`G-12: minor-journey redesign declares ${EXPECTED.minAcs} ACs`, () => {
    assert.equal(parseDoc('MIN').length, EXPECTED.minAcs);
  });

  it('G-13: AC ids are unique, contiguous and non-empty', () => {
    const acs = parseAcceptanceCriteria();
    const ids = acs.map(a => a.id);
    assert.equal(new Set(ids).size, ids.length, 'duplicate AC id');
    for (const prefix of ['NAT', 'MIN']) {
      const nums = ids
        .filter(id => id.startsWith(prefix))
        .map(id => Number(id.split('-')[1]))
        .sort((a, b) => a - b);
      nums.forEach((n, i) => {
        assert.equal(n, i + 1, `${prefix} ids must be contiguous from 1; found a gap at ${n}`);
      });
    }
    for (const ac of acs) {
      assert.ok(ac.criterion.length > 10, `${ac.id} criterion too short to be testable`);
      assert.ok(ac.source.length > 0, `${ac.id} has no source reference`);
    }
  });
});
