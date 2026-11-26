// submission.test.js — INTEGRITY layer 4
// Run: HARNESS_BASE_URL=http://localhost:3100 node --test --test-force-exit test/conformance/integrity/submission.test.js
//
// Invariants that must hold regardless of design choices. These are the assertions that
// would have CAUGHT the defects in the first place, so they are the most valuable part of
// the harness long-term: they outlive any particular screen design.
//
// Unlike improvements (which start red and go green), integrity failures are regressions
// and should gate a release.

const { describe, it, before } = require('node:test');
const assert = require('node:assert/strict');

const {
  parseFields,
  parseUploadRules,
  parsePages,
  parseJourneys,
} = require('../spec/parse-journey-map');
const { route, isPorted } = require('../map');
const { Session, probe, hasErrorSummary, text, BASE_URL } = require('../client');

const FIELDS = parseFields();
const UPLOAD = parseUploadRules();
let targetUp = false;
let fixtureMode = false;

/**
 * Fixture mode serves STATIC captures, so it cannot validate anything: every POST is
 * answered with the spec's next page regardless of the body. Running validation
 * assertions against it produces 25 meaningless failures that look like real defects.
 *
 * So this suite DECLARES ITSELF UNMEASURABLE there rather than reporting false negatives.
 * A harness that hides its own blind spots is worse than one with declared gaps.
 */
const UNMEASURABLE_IN_FIXTURES =
  'not measurable in fixture mode (static captures cannot validate input)';

before(async () => {
  const r = await probe(BASE_URL);
  targetUp = r.up;
  if (!targetUp) {
    console.error(`\n  Target not reachable at ${BASE_URL}\n`);
    return;
  }
  // Detect fixture mode by its marker cookie, so no configuration is needed.
  const session = new Session();
  await session.get('/journeytype');
  fixtureMode = session.cookies.get('fixture') === '1';
  if (fixtureMode) {
    console.error(
      `\n  Fixture mode detected: integrity checks report SKIP, not pass or fail.\n` +
        '  Point HARNESS_BASE_URL at a real build to measure them.\n',
    );
  }
});

function requireUp() {
  assert.ok(targetUp, `target unreachable at ${BASE_URL}`);
}

/** True when the current target cannot meaningfully answer a validation probe. */
function skipIfFixtures(t) {
  if (fixtureMode) {
    t.skip(UNMEASURABLE_IN_FIXTURES);
    return true;
  }
  return false;
}

describe(`Integrity: required means required (${BASE_URL})`, () => {
  // One test per page that has required fields: POST nothing, expect rejection.
  const byPage = new Map();
  for (const field of FIELDS.filter(f => f.required)) {
    if (!byPage.has(field.slug)) byPage.set(field.slug, []);
    byPage.get(field.slug).push(field);
  }

  for (const [slug, fields] of byPage) {
    if (!isPorted(slug)) continue;
    const target = route(slug);

    it(`I-req-${slug}: empty POST is rejected (${fields.length} required field(s))`, async t => {
      requireUp();
      if (skipIfFixtures(t)) return;
      const session = new Session();
      const res = await session.postForm(target, {}, { fromPath: target });

      // Acceptable rejections: re-render with an error summary, or 4xx.
      // NOT acceptable: a 302 onward, which means empty answers were accepted.
      if (res.status >= 300 && res.status < 400) {
        assert.fail(
          `${target} accepted an empty POST and redirected to ${res.location}. ` +
            `The spec marks ${fields.length} field(s) required here: ` +
            `${fields.map(f => f.name).join(', ')}`,
        );
      }
      if (res.status === 200) {
        assert.ok(
          hasErrorSummary(res.$),
          `${target} re-rendered without a govuk-error-summary; a rejected submission must ` +
            'tell the user what went wrong',
        );
      }
    });
  }
});

describe('Integrity: no record can submit without a citizenship section', () => {
  it('I-1: the escape-hatch path cannot produce an empty section', async t => {
    requireUp();
    if (skipIfFixtures(t)) return;
    if (!isPorted('/ajnationalityact')) return; // page removed; invariant satisfied

    const target = route('/ajnationalityact');
    const session = new Session();
    const page = await session.get(target);
    if (page.status !== 200) return;

    const field = FIELDS.find(f => f.slug === '/ajnationalityact' && f.type === 'radios');
    const textField = FIELDS.find(f => f.slug === '/ajnationalityact' && f.type === 'text');
    if (!field) return;

    // Select "None of the above apply" and submit the companion text field EMPTY.
    // In the captured service this succeeds, producing a record with no section at all,
    // because the text field is validation `required: false` behind a valid radio choice.
    const body = { [`answers[${field.name}]`]: 'None of the above apply' };
    if (textField) body[`answers[${textField.name}]`] = '';

    const res = await session.postForm(target, body, { fromPath: target });
    if (res.status >= 300 && res.status < 400) {
      assert.fail(
        'Selecting "None of the above apply" with an empty explanation was ACCEPTED ' +
          `(302 → ${res.location}). That yields a submitted record with no citizenship ` +
          'section. Either make the field conditionally required or replace the option ' +
          'with "I don\'t know" routing to the assisted fallback (D5, MIN-4, NAT-6).',
      );
    }
  });
});

describe('Integrity: upload rules are enforced server-side', () => {
  it(`I-2: upload page declares the ${UPLOAD.maxFiles}-file / ${mb(UPLOAD.maxSizeBytes)} limits`, async () => {
    requireUp();
    if (!isPorted('/ajuploadsupporting')) return;
    const res = await new Session().get(route('/ajuploadsupporting'));
    assert.equal(res.status, 200, 'upload page not reachable');

    const body = text(res.$);
    // The captured service renders a REMAINING count that decrements as files are added
    // ("You can add 9 more files"), not the static cap. Assert that a file-count limit is
    // communicated at all, rather than pinning the exact number — a rebuild may reasonably
    // say "up to 10 files" instead.
    assert.match(
      body,
      /\d+\s*(more\s*)?files?/i,
      `upload page must communicate a file-count limit (spec cap: ${UPLOAD.maxFiles})`,
    );
    assert.match(
      body,
      /\b7\s*mb\b/i,
      'upload page must state the 7MB per-file limit',
    );
  });

  it('I-3: the file input exists and accepts a bounded type list', async () => {
    requireUp();
    if (!isPorted('/ajuploadsupporting')) return;
    const res = await new Session().get(route('/ajuploadsupporting'));
    if (res.status !== 200) return;

    const input = res.$('input[type="file"]').first();
    assert.ok(input.length, 'no file input on the upload page');

    const accept = input.attr('accept');
    if (accept) {
      assert.doesNotMatch(
        accept,
        /^\s*\*\/?\*?\s*$/,
        'accept="*" defeats the point; the spec lists an explicit MIME allowlist',
      );
    }
    // Server-side enforcement is asserted separately in I-6/I-7 below, which actually upload.
  });

  it('I-6: the server rejects a disallowed MIME type', async t => {
    requireUp();
    if (skipIfFixtures(t)) return;
    if (!isPorted('/ajuploadsupporting')) return;

    // An `accept` attribute is a client-side hint that a crafted request ignores entirely, so
    // the only way to prove enforcement is to send a disallowed type and see it refused. This
    // was previously listed as unmeasurable; it is not.
    const target = route('/ajuploadsupporting');
    const session = new Session();
    const res = await session.postFile(target, {
      field: 'ajuploadsupporting_multiupload_1',
      filename: 'payload.exe',
      contentType: 'application/x-msdownload',
      content: 'MZ',
    });

    assert.ok(
      res.status < 300 || res.status >= 400,
      `a disallowed MIME type was ACCEPTED (${res.status} → ${res.location}). ` +
        'The accept attribute is not enforcement.',
    );
    if (res.status === 200 && res.$) {
      assert.ok(
        hasErrorSummary(res.$),
        'the file was refused but no error summary explains why',
      );
    }
  });

  it(`I-7: the server rejects a file over ${mb(UPLOAD.maxSizeBytes)}`, async t => {
    requireUp();
    if (skipIfFixtures(t)) return;
    if (!isPorted('/ajuploadsupporting')) return;

    const target = route('/ajuploadsupporting');
    const session = new Session();
    const res = await session.postFile(target, {
      field: 'ajuploadsupporting_multiupload_1',
      filename: 'huge.pdf',
      contentType: 'application/pdf',
      // One byte over the documented cap.
      content: 'x'.repeat(UPLOAD.maxSizeBytes + 1),
    });

    assert.ok(
      res.status < 300 || res.status >= 400,
      `an oversized file was ACCEPTED (${res.status} → ${res.location})`,
    );
    // A size rejection is an ordinary mistake on a service asking for photographs of
    // documents, so it must be an ordinary form error — never a 5xx.
    assert.ok(
      res.status < 500,
      `an oversized file produced ${res.status}; the applicant must see a form error, ` +
        'not a server error page',
    );
  });
});

describe('Integrity: minor eligibility bounds', () => {
  it('I-4: an age above 17 is rejected on the minor path', async t => {
    requireUp();
    if (skipIfFixtures(t)) return;
    if (!isPorted('/minorsdateofbirthandstatus')) return;
    const target = route('/minorsdateofbirthandstatus');
    const session = new Session();
    const page = await session.get(target);
    if (page.status !== 200) return;

    const ageField = FIELDS.find(
      f => f.slug === '/minorsdateofbirthandstatus' && f.type === 'number',
    );
    assert.ok(ageField, 'spec records no age field on the minor DOB page');

    const res = await session.postForm(
      target,
      { [`answers[${ageField.name}]`]: '25' },
      { fromPath: target },
    );
    if (res.status >= 300 && res.status < 400) {
      assert.fail(
        `age 25 was accepted on the minor path (302 → ${res.location}). The spec sets ` +
          'validation maximum 17.',
      );
    }
  });

  it('I-5: every page in the spec inventory responds (no silent 500s)', async () => {
    requireUp();
    const session = new Session();
    const broken = [];
    for (const page of parsePages()) {
      if (!isPorted(page.slug)) continue;
      const res = await session.get(route(page.slug));
      if (res.status >= 500) broken.push(`${route(page.slug)} → ${res.status}`);
    }
    assert.deepEqual(broken, [], 'pages returning a server error');
  });
});

describe('Integrity: a withdrawn answer must not persist', () => {
  const SENTINEL = 'Zzwithdrawnzz';

  /**
   * Walk the adult route from the start to a target page, answering each page on the way.
   *
   * Needed because nothing downstream of the applicant's actual position is reachable state:
   * `/check-answers` reconstructs the route by walking `next()` from `/journeytype`, so a
   * session that answered ONLY `/ajnewname` renders an empty summary. My first attempt at
   * this test asserted on that empty summary and passed against a build with the defect
   * deliberately reintroduced — a vacuous assertion, which is worse than no assertion because
   * it reports coverage it does not have.
   */
  async function walkTo(session, targetSlug) {
    for (const slug of parseJourneys()['adult-own-name']) {
      if (slug === targetSlug) return true;
      if (!isPorted(slug)) return false;
      const target = route(slug);
      const page = await session.get(target);
      if (page.status !== 200) return false;

      const body = {};
      for (const field of FIELDS.filter(f => f.slug === slug)) {
        if (!field.required) continue;
        const inputs = page.$(`input[name*="${field.name}"]`);
        if (field.type === 'radios' || field.type === 'checkboxes') {
          const first = inputs.first();
          if (first.attr('name') && first.attr('value')) {
            body[first.attr('name')] = first.attr('value');
          }
          continue;
        }
        const name = inputs.first().attr('name') || `answers[${field.name}]`;
        body[name] = field.type === 'number' ? '10' : 'Test';
      }
      const res = await session.postForm(target, body, { fromPath: target });
      if (!(res.status >= 300 && res.status < 400)) return false;
    }
    return false;
  }

  it('I-8: clearing an optional field deletes the stored answer', async t => {
    requireUp();
    if (skipIfFixtures(t)) return;
    if (!isPorted('/ajnewname')) return;

    // The ABSENCE half of the invariant, which nothing in this harness covered. I-1 asserts the
    // nationality free text is PRESENT when the escape hatch is chosen; no test asserted an answer
    // is GONE once withdrawn. RERUN-4 lived in exactly that gap: `readPostedAnswers()` drops empty
    // values and the writer was `Object.assign`, so a cleared field was merely absent from the
    // posted object and the merge kept the old value. No code path in the service could delete an
    // answer. A middle name entered, then submitted blank, stayed in the input and on the summary —
    // a name the applicant withdrew riding onto a legal name-change record.
    const target = route('/ajnewname');
    const session = new Session();

    const pageFields = FIELDS.filter(f => f.slug === '/ajnewname' && f.type === 'text');
    // Read requiredness from the spec inventory rather than hard-coding a field name, so a rename
    // makes this fail rather than silently skip.
    const optional = pageFields.find(f => f.required === false);
    const required = pageFields.filter(f => f.required !== false);
    if (!optional || required.length === 0) {
      t.skip('no optional text field on /ajnewname in the spec inventory');
      return;
    }

    assert.ok(
      await walkTo(session, '/ajnewname'),
      'could not reach /ajnewname by answering the adult route; cannot measure this invariant',
    );

    const filled = {};
    for (const f of required) filled[`answers[${f.name}]`] = 'Test';
    filled[`answers[${optional.name}]`] = SENTINEL;
    const stored = await session.postForm(target, filled, { fromPath: target });
    assert.ok(
      stored.status >= 300 && stored.status < 400,
      `could not store a value to clear (got ${stored.status})`,
    );

    // The applicant returns and submits that field blank — withdrawing the answer.
    const cleared = { ...filled, [`answers[${optional.name}]`]: '' };
    const res = await session.postForm(target, cleared, { fromPath: target });
    assert.ok(
      res.status >= 300 && res.status < 400,
      `clearing an optional field was rejected (${res.status}); the field is optional, so ` +
        'blank must be valid',
    );

    // Assert on the input's VALUE ATTRIBUTE, not on page text. A stored answer is replayed as
    // `value="…"` and never appears in `$('main').text()` — my first version asserted on the text
    // and so could not fail. Reading the attribute is the only assertion that sees stored state.
    const after = await session.get(target);
    const replayed = after.$(`input[name*="${optional.name}"]`).first().attr('value');
    assert.ok(
      !replayed,
      `the withdrawn value is still replayed into the input (value="${replayed}"). No code ` +
        'path can delete an answer, so it persists to submission (RERUN-4).',
    );

    // And gone from the summary the applicant is asked to confirm — that is the page they are
    // told represents what they are sending, so a stale value there is the one that reaches the deed.
    if (isPorted('/check-answers')) {
      const summary = await session.get(route('/check-answers'));
      if (summary.status === 200) {
        assert.ok(
          !text(summary.$).includes(SENTINEL),
          'the withdrawn value still appears on check-answers, the page the applicant confirms ' +
            'before submitting (RERUN-4).',
        );
      }
    }
  });
});

function mb(bytes) {
  return `${Math.round(bytes / 1024 / 1024)}MB`;
}
