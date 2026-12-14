// defects.test.js — IMPROVEMENTS layer 2a
// Run: HARNESS_BASE_URL=http://localhost:3100 node --test --test-force-exit test/conformance/improvements/defects.test.js
//
// Asks: did we FIX what we said we'd fix? Asserts each of the 10 defects in
// journey-map.md §7 is ABSENT. This is the inverse of parity — here, resembling the
// captured service is a failure.
//
// Expect these to be RED on day one and against fixture mode. A 0/10 score is the
// correct starting point, not a broken harness.
//
// Hand-written, not generated: each defect needs a bespoke assertion. Every test is
// tagged with its stable spec id so the report can trace a result to a spec line.
//
// Where a defect is partly editorial (D3, D7, D9), the mechanical part is asserted and
// the judgement part is recorded as MANUAL rather than faked into a pass.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const { parseDefects } = require('../spec/parse-journey-map');
const { route, isPorted } = require('../map');
const { Session, probe, text, h1, optionsFor, BASE_URL } = require('../client');

const DEFECTS = new Map(parseDefects().map(d => [d.id, d]));

/**
 * ARIA attribute names that actually exist. Deliberately explicit rather than a regex:
 * the whole point of D11 is that a plausible-looking name (aria-labelled-by) is not real.
 */
const VALID_ARIA = new Set([
  'aria-activedescendant', 'aria-atomic', 'aria-autocomplete', 'aria-busy', 'aria-checked',
  'aria-colcount', 'aria-colindex', 'aria-colspan', 'aria-controls', 'aria-current',
  'aria-describedby', 'aria-description', 'aria-details', 'aria-disabled', 'aria-dropeffect',
  'aria-errormessage', 'aria-expanded', 'aria-flowto', 'aria-grabbed', 'aria-haspopup',
  'aria-hidden', 'aria-invalid', 'aria-keyshortcuts', 'aria-label', 'aria-labelledby',
  'aria-level', 'aria-live', 'aria-modal', 'aria-multiline', 'aria-multiselectable',
  'aria-orientation', 'aria-owns', 'aria-placeholder', 'aria-posinset', 'aria-pressed',
  'aria-readonly', 'aria-relevant', 'aria-required', 'aria-roledescription', 'aria-rowcount',
  'aria-rowindex', 'aria-rowspan', 'aria-selected', 'aria-setsize', 'aria-sort',
  'aria-valuemax', 'aria-valuemin', 'aria-valuenow', 'aria-valuetext',
]);
let targetUp = false;

/** Things a test needs to say "this part needs a human". Collected into the report. */
const MANUAL_REVIEW = [];
function manual(id, what) {
  MANUAL_REVIEW.push({ id, what });
}

before(async () => {
  const result = await probe(BASE_URL);
  targetUp = result.up;
  if (!targetUp) console.error(`\n  Target not reachable at ${BASE_URL}\n`);
});

function need(id) {
  const d = DEFECTS.get(id);
  assert.ok(d, `defect ${id} missing from journey-map.md §7`);
  return d;
}

async function load(slug) {
  assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
  assert.ok(isPorted(slug), `${slug} is a documented non-port; defect test not applicable`);
  const session = new Session();
  const res = await session.get(route(slug));
  assert.equal(res.status, 200, `${route(slug)} returned ${res.status}`);
  return res;
}

describe(`Improvements: defects fixed (${BASE_URL})`, () => {
  it('D1: contact number is a tel input, not text/number', async () => {
    need('D1');
    const res = await load('/contacttelephonenumber');
    const input = res.$('input[name*="contacttelephonenumber"], input[id*="contacttelephonenumber"]')
      .filter((_, el) => (res.$(el).attr('type') || 'text') !== 'hidden')
      .first();
    assert.ok(input.length, 'no contact-number input found');

    assert.equal(
      input.attr('type'),
      'tel',
      'phone field must be type="tel" (GOV.UK guidance); captured service uses type="text"',
    );
    assert.equal(
      input.attr('autocomplete'),
      'tel',
      'phone field must set autocomplete="tel"',
    );
  });

  it('D2: minor DOB page title and h1 agree', async () => {
    need('D2');
    const res = await load('/minorsdateofbirthandstatus');
    const title = res.$('title').text().split(' - ')[0].replace(/\s+/g, ' ').trim();
    const heading = h1(res.$);
    assert.equal(
      norm(title),
      norm(heading),
      `<title> "${title}" and <h1> "${heading}" must describe the same page`,
    );
  });

  it('D3: Act sections are in a defensible order', async () => {
    need('D3');

    // The strongest possible fix for this defect is not serving the list at all, which is what NAT-1
    // requires and what map.js records for this slug. Checked before load(), because load() refuses a
    // documented non-port -- correctly, for the defects that need a page to inspect, but this is the
    // one where its absence *is* the fix. Same reasoning as the length-zero branch below, one step
    // earlier: a list that does not exist cannot be in a bad order.
    if (!isPorted('/ajnationalityact')) {
      manual('D3', 'derived instead of asked; confirm /citizenshipsection presents the section well');
      return;
    }

    const res = await load('/ajnationalityact');
    const opts = optionsFor(res.$, 'ajnationalityact_radios_1')
      .map(o => o.value || o.label)
      .filter(v => /section/i.test(v));

    if (opts.length === 0) {
      // A rebuild that derives the section (NAT-1) removes this list entirely — which
      // resolves D3 by construction.
      return;
    }
    const nums = opts.map(o => Number((o.match(/(\d+)/) || [])[1]));
    const captured = [1, 11, 37, 6];
    assert.notDeepEqual(
      nums,
      captured,
      'sections still in the captured arbitrary order 1(1), 11(1), 37(1), 6(1)',
    );
    manual('D3', 'confirm the chosen ordering is by prevalence or numeric, and documented');
  });

  it('D4: no double spaces in additional-parent labels', async () => {
    need('D4');
    const res = await load('/additionalparentdetails');
    const labels = res.$('label').map((_, el) => res.$(el).text()).get();
    const doubled = labels
      .map(l => l.replace(/&nbsp;/g, ' '))
      .filter(l => /\w  +\w/.test(l))
      .map(l => l.replace(/\s+/g, '·').slice(0, 60));
    assert.deepEqual(doubled, [], 'labels contain repeated internal spaces');
  });

  it('D5: nationality offers a route for "none of these"', async () => {
    need('D5');
    const res = await load('/ajnationality');
    const opts = optionsFor(res.$, 'ajnationality_radios_1');
    assert.ok(opts.length > 0, 'no nationality options found');
    const hasEscape = opts.some(o =>
      /none|other|not (listed|sure)|don'?t know/i.test(`${o.value} ${o.label}`),
    );
    assert.ok(
      hasEscape,
      'nationality has only the three citizenship options, so an out-of-scope applicant ' +
        'cannot answer truthfully (see minor-journey redesign §4.4)\n' +
        `   present: ${opts.map(o => o.value || o.label).join(' | ')}`,
    );
  });

  it('D6: minor-path nationality names the minor, never "applicant"', async () => {
    need('D6');
    // The minor fork may live at a new slug; try the redesign's name first.
    const session = new Session();
    let res = await session.get('/minorsnationality');
    if (res.status !== 200) res = await session.get(route('/ajnationality'));
    assert.equal(res.status, 200, 'no minor-path nationality page reachable');

    const body = text(res.$);
    assert.doesNotMatch(
      body,
      /applicant/i,
      'minor-path nationality copy still says "applicant"; the subject is the minor ' +
        '(minor-journey redesign §3, MIN-1)',
    );
    assert.match(body, /minor/i, 'minor-path nationality copy should name the minor');
  });

  it('D7: adult supporting-documents copy is person-consistent', async () => {
    need('D7');
    const res = await load('/ajuploadsupportinginfo');
    const items = res.$('li').map((_, el) => res.$(el).text().replace(/\s+/g, ' ').trim()).get();
    const mixed = items.filter(i => /\bapplicant'?s?\b/i.test(i) && /\byou(r)?\b/i.test(i));
    assert.deepEqual(
      mixed.map(m => m.slice(0, 70)),
      [],
      'list items mix second and third person ("the applicant is…" vs "put you in danger")',
    );
    manual('D7', 'confirm whole-page voice consistency, not just per-item');
  });

  it('D8: parent status and second-parent consent are asked, not assumed', async () => {
    need('D8');
    const session = new Session();
    const parents = await session.get(route('/parentsdetails'));
    const additional = await session.get(route('/additionalparentdetails'));
    const combined = `${text(parents.$)} ${additional.status === 200 ? text(additional.$) : ''}`;

    assert.match(
      combined,
      /consent|agree/i,
      'the minor supporting-documents page requires a court order when a second parent ' +
        'has not consented, but consent is never asked as a field (D8)',
    );
    assert.match(
      combined,
      /marital|married|widow|divorc/i,
      "document requirements depend on the parent's marital status, which is never asked",
    );
  });

  it('D9: the two declarations are distinguishable', async () => {
    need('D9');
    // MUST be the MINOR check-answers page. Only a minor application passes through both
    // /onbehalfofminordeclaration AND /ajconsent, producing two rows both labelled
    // "Declaration". Loading the adult CYA finds one row and passes vacuously — that was
    // a real false positive caught against fixture mode.
    assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
    const session = new Session();
    const res = await session.get(`${route('/check-answers')}?journey=minor-journey`);
    assert.equal(res.status, 200, 'minor check-answers page not reachable');

    const keys = res.$('.govuk-summary-list__key, dt')
      .map((_, el) => res.$(el).text().replace(/\s+/g, ' ').trim())
      .get();

    // Sanity-check we really got the minor page, so this can never pass vacuously again. Anchored on a
    // "Minor's …" row: a bare /minor/ matches the /journeytype question on every summary.
    assert.ok(
      keys.some(k => /^minor's/i.test(k)),
      'this does not look like the minor check-answers page (no "Minor\'s …" rows found); ' +
        'D9 must be asserted against the minor journey',
    );

    const declarations = keys.filter(k => /^declaration$/i.test(k));
    assert.ok(
      declarations.length <= 1,
      `minor check-answers shows ${declarations.length} rows labelled exactly "Declaration"; ` +
        'a minor application has two different declarations and they must be told apart',
    );
    manual('D9', 'confirm the distinct labels read well, not just that they differ');
  });

  it('D10: two collected emails are distinguishable on check-your-answers', async () => {
    need('D10');
    assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
    const session = new Session();

    // The field hints already differ in the captured service — verified, so asserting that
    // would pass vacuously. The real defect is on the SUMMARY: both emails render as rows
    // labelled identically "Email address", so a user reviewing their answers cannot tell
    // which is which. Assert against a branch that collects both.
    const rep = await session.get(route('/legalrepresentative'));
    if (rep.status !== 200) return; // branch not built; nothing to disambiguate

    const cya = await session.get(
      `${route('/check-answers')}?journey=change_name_legal_rep`,
    );
    assert.equal(cya.status, 200, 'legal-rep check-answers page not reachable');

    const keys = cya.$('.govuk-summary-list__key, dt')
      .map((_, el) => cya.$(el).text().replace(/\s+/g, ' ').trim())
      .get();
    // Sanity-check we really got a summary holding both emails, so this cannot pass vacuously: the app
    // ignores `?journey=`, and the harness session's own draft has no email rows at all.
    assert.ok(
      keys.filter(k => /email/i.test(k)).length >= 2,
      'this does not look like a legal-rep check-answers page (fewer than two email rows); ' +
        'D10 must be asserted against a summary that holds both the representative and submitter emails',
    );

    const emailRows = keys.filter(k => /^email address$/i.test(k));

    assert.ok(
      emailRows.length <= 1,
      `check-answers shows ${emailRows.length} rows labelled exactly "Email address". ` +
        'This branch collects both a representative and a submitter email; the summary must ' +
        'say whose each one is.',
    );
  });

  it('D11: no invalid ARIA attribute names', async () => {
    need('D11');
    const res = await load('/ajuploadsupporting');
    // The captured service has aria-labelled-by (with a hyphen) on the uploaded-file
    // summary list. That attribute does not exist, so it is silently ignored and the list
    // has no accessible name. axe rates it critical. Found by the a11y layer, not by review.
    const html = res.$.html();
    const invalid = [...html.matchAll(/\saria-([a-z-]+)=/g)]
      .map(m => `aria-${m[1]}`)
      .filter(a => !VALID_ARIA.has(a));
    assert.deepEqual(
      [...new Set(invalid)],
      [],
      'invalid ARIA attribute name(s); note aria-labelledby has NO hyphen before "by"',
    );
  });

  it('D12: interactive targets are not obviously undersized', async () => {
    need('D12');
    // Geometry needs a browser, so the full check lives in the a11y layer
    // (test/conformance/a11y/pages.spec.ts, axe rule target-size). Here we assert only the
    // cheap structural precondition: GOV.UK's own classes size links and buttons correctly,
    // so their ABSENCE is the reliable HTML-level signal.
    const res = await load('/journeytype');
    const back = res.$('a.govuk-back-link');
    assert.ok(back.length > 0, 'no govuk-back-link found');
    manual(
      'D12',
      'target-size (WCAG 2.2 AA 2.5.8) is measured in the a11y layer — 50 failures across ' +
        'all 25 captured pages. Run: npm run test:conformance:a11y',
    );
  });
});

process.on('exit', () => {
  if (MANUAL_REVIEW.length) {
    console.log('\n  Manual review required (mechanical part asserted above):');
    for (const m of MANUAL_REVIEW) console.log(`    ${m.id}: ${m.what}`);
  }
});

function norm(s) {
  return (s || '').toLowerCase().replace(/[’']/g, "'").replace(/\s+/g, ' ').trim();
}
