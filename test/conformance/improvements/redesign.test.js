// redesign.test.js — IMPROVEMENTS layer 2b
// Run: HARNESS_BASE_URL=http://localhost:3100 node --test --test-force-exit test/conformance/improvements/redesign.test.js
//
// Asserts the 17 acceptance criteria from the two redesign documents (§9a tables).
//
// SCOPE LIMIT, deliberate: these assert STRUCTURE — that a section is derived, shown,
// and recorded with provenance — NOT that a given date/place combination yields the
// legally correct section. Both redesign documents state the legal mapping is unvalidated
// (nationality-act §3, minor-journey §3). Encoding it here would bake unreviewed legal
// logic into the test suite, which is exactly what those documents warn against.
//
// Expect all RED against fixture mode: the captures are the pre-redesign service.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const { parseDoc } = require('../spec/parse-redesign');
const { route, isPorted } = require('../map');
const { Session, probe, text, optionsFor, BASE_URL } = require('../client');

const NAT = new Map(parseDoc('NAT').map(a => [a.id, a]));
const MIN = new Map(parseDoc('MIN').map(a => [a.id, a]));
let targetUp = false;

const PROVENANCE = [
  'derived',
  'derived-confirmed',
  'applicant-asserted',
  'caseworker-determined',
  'awaiting-caseworker',
];

before(async () => {
  const r = await probe(BASE_URL);
  targetUp = r.up;
  if (!targetUp) console.error(`\n  Target not reachable at ${BASE_URL}\n`);
});

function ac(map, id) {
  const found = map.get(id);
  assert.ok(found, `${id} missing from the redesign §9a table`);
  return found;
}

async function get(path) {
  assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
  const session = new Session();
  return session.get(path);
}

/** Any page in the citizenship step, whichever slug the rebuild uses. */
async function citizenshipPages() {
  const candidates = [
    '/citizenshipsection',
    '/minorsnationalityact',
    '/minorsnationality',
    '/naturalisation',
    '/placeofbirth',
    isPorted('/ajnationalityact') ? route('/ajnationalityact') : null,
    isPorted('/ajnationality') ? route('/ajnationality') : null,
  ].filter(Boolean);

  const found = [];
  for (const path of candidates) {
    const res = await get(path);
    if (res.status === 200) found.push({ path, res });
  }
  return found;
}

describe(`Improvements: nationality redesign ACs (${BASE_URL})`, () => {
  it('NAT-1: no screen asks the applicant to pick an Act section unaided', async () => {
    ac(NAT, 'NAT-1');
    const pages = await citizenshipPages();
    assert.ok(pages.length > 0, 'no citizenship pages reachable at all');

    for (const { path, res } of pages) {
      const opts = optionsFor(res.$, 'radios').concat(
        optionsFor(res.$, 'section'),
        optionsFor(res.$, 'nationalityact'),
      );
      const statutory = opts.filter(o =>
        /section\s*\d+\s*\(\s*\d+\s*\)/i.test(`${o.value} ${o.label}`),
      );
      assert.deepEqual(
        statutory.map(o => o.value || o.label),
        [],
        `${path} still offers statutory sections as choices; the service must derive them ` +
          '(nationality-act redesign §4)',
      );
    }
  });

  it('NAT-2: the derived section is shown to the applicant', async () => {
    ac(NAT, 'NAT-2');
    const pages = await citizenshipPages();
    const shows = pages.some(({ res }) =>
      /based on your answers|we (have )?work(ed)? this out|your application will record/i.test(
        text(res.$),
      ),
    );
    assert.ok(
      shows,
      'no page reports a derived section back to the applicant (NAT-2). A derived answer ' +
        'must be shown, never silently assumed.',
    );
  });

  it('NAT-3: an expandable explanation accompanies the derived section', async () => {
    ac(NAT, 'NAT-3');
    const pages = await citizenshipPages();
    const explained = pages.some(({ res }) => {
      const details = res.$('details.govuk-details, details').text();
      return /work(ed)? (this )?out|how we|because you told us/i.test(details);
    });
    assert.ok(
      explained,
      'no <details> element explains how the section was derived (NAT-3)',
    );
  });

  it('NAT-4: the applicant can challenge a derived section', async () => {
    ac(NAT, 'NAT-4');
    const pages = await citizenshipPages();
    const challengeable = pages.some(({ res }) =>
      /does ?n'?t look right|not correct|this is wrong|tell us why|change this/i.test(text(res.$)),
    );
    assert.ok(
      challengeable,
      'no route to challenge a derived section (NAT-4). An informed applicant must be able ' +
        'to flag a wrong derivation.',
    );
  });

  it('NAT-5: provenance is recorded from the fixed vocabulary', async () => {
    ac(NAT, 'NAT-5');
    const session = new Session();
    // Provenance is server state; expose it via a debug endpoint or a hidden field.
    const probes = ['/__conformance/case', '/__test/case'];
    let payload = null;
    for (const p of probes) {
      const res = await session.get(p);
      if (res.status === 200) {
        try {
          payload = JSON.parse(res.html);
          break;
        } catch {
          /* not JSON; keep looking */
        }
      }
    }
    assert.ok(
      payload,
      'no case-state endpoint found. To measure NAT-5/MIN-6 the build should expose ' +
        `read-only case state at one of: ${probes.join(', ')}`,
    );
    const value = payload.nationalitySectionProvenance || payload.provenance;
    assert.ok(value, 'case state carries no provenance field (NAT-5)');
    assert.ok(
      PROVENANCE.includes(value),
      `provenance "${value}" is not in the agreed vocabulary: ${PROVENANCE.join(', ')}`,
    );
  });

  it('NAT-6: an undetermined section does not block submission', async () => {
    ac(NAT, 'NAT-6');
    const pages = await citizenshipPages();
    const hasDontKnow = pages.some(({ res }) =>
      optionsFor(res.$, 'radios').some(o => /don'?t know|not sure|unsure/i.test(`${o.value} ${o.label}`)),
    );
    assert.ok(
      hasDontKnow,
      'no "I don\'t know" answer exists, so an applicant who cannot answer is blocked ' +
        '(NAT-6, NAT-8). The fallback must let them continue to submission.',
    );
  });

  it('NAT-7: place of birth comes from a managed country list', async () => {
    ac(NAT, 'NAT-7');
    const res = await get('/placeofbirth');
    assert.equal(
      res.status,
      200,
      'no /placeofbirth page. Place of birth is collected nowhere in the captured service ' +
        '(verified across all 57 captures) and is required for derivation (NAT-7).',
    );
    const select = res.$('select');
    const datalist = res.$('datalist');
    assert.ok(
      select.length > 0 || datalist.length > 0,
      'place of birth must offer a managed list (select or autocomplete with a ' +
        '<select> fallback), not a free-text input',
    );
    const optionCount = res.$('select option, datalist option').length;
    assert.ok(
      optionCount > 50,
      `country list has only ${optionCount} entries; expected a full register`,
    );
  });

  it('NAT-8: "I don\'t know" is available on every conditional citizenship question', async () => {
    ac(NAT, 'NAT-8');
    const conditionals = ['/parentstatusatbirth', '/britishcitizen', '/naturalisation'];
    const reachable = [];
    for (const path of conditionals) {
      const res = await get(path);
      if (res.status === 200) reachable.push({ path, res });
    }
    assert.ok(reachable.length > 0, `none of the conditional pages exist: ${conditionals.join(', ')}`);

    for (const { path, res } of reachable) {
      const opts = optionsFor(res.$, 'radios');
      const hasUnknown = opts.some(o => /don'?t know|not sure|unsure/i.test(`${o.value} ${o.label}`));
      assert.ok(hasUnknown, `${path} offers no "I don't know" answer (NAT-8)`);
    }
  });
});

describe(`Improvements: minor-journey redesign ACs (${BASE_URL})`, () => {
  /**
   * The minor path's NATIONALITY page (the citizenship-category question).
   * MIN-1 asserts against this one.
   */
  async function minorNationality() {
    const res = await get('/minorsnationality');
    if (res.status === 200) return { path: '/minorsnationality', res, forked: true };
    const path = route('/ajnationality');
    return { path, res: await get(`${path}?journey=minor-journey`), forked: false };
  }

  /**
   * The minor path's ACT SECTION page — a DIFFERENT page from the above.
   *
   * MIN-2, MIN-3 and MIN-4 are all about statutory sections, which live here, not on the
   * nationality page. Resolving them to the nationality page made all three pass vacuously
   * against fixture mode: a real false-positive caught by the harness's own self-test.
   */
  async function minorActSection() {
    const res = await get('/minorsnationalityact');
    if (res.status === 200) return { path: '/minorsnationalityact', res, forked: true };
    if (!isPorted('/ajnationalityact')) return { path: null, res: null, forked: false };
    const path = route('/ajnationalityact');
    return { path, res: await get(`${path}?journey=minor-journey`), forked: false };
  }

  /** Guard: assert we really landed on a page that discusses Act sections. */
  function assertIsActPage(path, res) {
    assert.ok(res && res.status === 200, `${path}: Act-section page not reachable`);
    assert.match(
      text(res.$),
      /British Nationality Act|section/i,
      `${path} does not look like the Act-section page; MIN-2/3/4 must assert against it`,
    );
  }

  it('MIN-1: minor-path nationality names the minor, not "applicant"', async () => {
    ac(MIN, 'MIN-1');
    const { path, res } = await minorNationality();
    assert.equal(res.status, 200, `${path} not reachable`);
    const body = text(res.$);
    assert.doesNotMatch(
      body,
      /applicant/i,
      `${path}: the subject is the minor (confirmed 2026-08-04) but the copy still says ` +
        '"applicant", while the person answering is a parent',
    );
    assert.match(body, /minor/i, `${path} should name the minor as the subject`);
  });

  it('MIN-2: section 11(1) is absent from the minor path', async () => {
    ac(MIN, 'MIN-2');
    const { path, res } = await minorActSection();
    if (path === null) return; // Act page consciously removed — MIN-2 satisfied by construction
    assertIsActPage(path, res);
    const body = text(res.$);
    assert.doesNotMatch(
      body,
      /section\s*11\s*\(\s*1\s*\)/i,
      'Section 11(1) requires birth on or before 31 December 1982 and the service caps the ' +
        "minor's age at 17, so it can never apply to a minor. It must not be offered.",
    );
  });

  it('MIN-3: the s.1(1) hint drops the always-satisfied date thresholds', async () => {
    ac(MIN, 'MIN-3');
    const { path, res } = await minorActSection();
    if (path === null) return; // derived away entirely — fine
    assertIsActPage(path, res);
    const body = text(res.$);
    if (!/section\s*1\s*\(\s*1\s*\)/i.test(body)) return; // no s.1(1) offered — fine
    assert.doesNotMatch(
      body,
      /1 January 1983|21 May 2002/i,
      'both thresholds are always satisfied for anyone aged 17 or under, so stating them ' +
        'adds only reading burden (minor-journey redesign §4.1)',
    );
  });

  it('MIN-4: no optional free-text escape hatch can yield an empty section', async () => {
    ac(MIN, 'MIN-4');
    const { path, res } = await minorActSection();
    if (path === null) return; // escape hatch removed with the page
    assertIsActPage(path, res);
    const opts = optionsFor(res.$, 'radios');
    const noneOfAbove = opts.find(o => /none of the above/i.test(`${o.value} ${o.label}`));
    if (!noneOfAbove) return; // replaced, as the redesign requires

    // If "None of the above" survives, its companion text field must be required.
    const textInput = res.$('input[type="text"]').filter((_, el) => {
      const name = res.$(el).attr('name') || '';
      return /nationalityact|section/i.test(name);
    });
    const required =
      textInput.attr('required') !== undefined ||
      textInput.attr('aria-required') === 'true';
    assert.ok(
      required,
      '"None of the above apply" pairs with an OPTIONAL free-text field, so a record can be ' +
        'submitted with no section at all. Replace it with "I don\'t know" routing to the ' +
        'assisted fallback (MIN-4).',
    );
  });

  it('MIN-5: the minor documents page requests citizenship evidence', async () => {
    ac(MIN, 'MIN-5');
    const res = await get(route('/supporting-documents-if-applying-to-change-the-name-of-a-minor'));
    assert.equal(res.status, 200, 'minor supporting-documents page not reachable');
    const body = text(res.$);
    assert.match(
      body,
      /citizen|nationality|passport|naturalisation/i,
      'the service records an assertion about the minor\'s citizenship but this page requests ' +
        'no evidence for it — zero mentions of citizen/naturalisation/passport, against three ' +
        'each on the adult page (MIN-5)',
    );
  });

  it('MIN-6: nationalitySubject is stored and equals "minor"', async () => {
    ac(MIN, 'MIN-6');
    const session = new Session();
    let payload = null;
    for (const p of ['/__conformance/case', '/__test/case']) {
      const res = await session.get(p);
      if (res.status === 200) {
        try {
          payload = JSON.parse(res.html);
          break;
        } catch {
          /* keep looking */
        }
      }
    }
    assert.ok(payload, 'no case-state endpoint found to verify nationalitySubject (MIN-6)');
    assert.equal(
      payload.nationalitySubject,
      'minor',
      'the minor journey must record nationalitySubject="minor" explicitly. Its absence is ' +
        'what made the original defect undetectable in stored data.',
    );
  });

  it('MIN-7: the minor\'s place of birth is collected', async () => {
    ac(MIN, 'MIN-7');
    const candidates = ['/minorsplaceofbirth', '/placeofbirth'];
    let found = null;
    for (const path of candidates) {
      const res = await get(path);
      if (res.status === 200) found = { path, res };
    }
    assert.ok(
      found,
      `place of birth is collected nowhere (tried ${candidates.join(', ')}) but derivation ` +
        'requires it (MIN-7)',
    );
  });

  it('MIN-8: the parental-status question is asked only of s.1(1) candidates', async () => {
    ac(MIN, 'MIN-8');
    const res = await get('/parentstatusatbirth');
    assert.equal(
      res.status,
      200,
      'no /parentstatusatbirth page; derivation cannot distinguish s.1(1) from s.37(1) (MIN-8)',
    );
    // The question must be about the parent's status at the MINOR's birth, which the
    // submitting parent can actually answer.
    assert.match(
      text(res.$),
      /when (your child|the minor) was born|at the (time of the )?minor'?s birth/i,
      'the question must be framed around the minor\'s birth, which the answering parent ' +
        'remembers, not the applicant\'s own parents decades ago',
    );
  });

  it('MIN-9: an out-of-scope place of birth reaches an explicit outcome', async () => {
    ac(MIN, 'MIN-9');
    const res = await get('/cannot-use-this-service');
    const alt = res.status === 200 ? res : await get('/ineligible');
    assert.equal(
      alt.status,
      200,
      'no explicit "you may not be able to use this service" outcome exists. Today an ' +
        'out-of-scope applicant is trapped on a radio list that cannot describe them (MIN-9).',
    );
    assert.match(
      text(alt.$),
      /may not be able to use|cannot use this service/i,
      'the out-of-scope page must state the eligibility position plainly',
    );
  });
});
