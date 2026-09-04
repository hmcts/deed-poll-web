/**
 * Direct unit tests for readPostedAnswers().
 *
 * Written after adversarial review of Phase 0 pointed out this is the most branch-dense
 * function in the codebase (nested / flat / bare / array / composite-object) yet had zero
 * direct tests — all coverage was incidental through one controller path that only ever
 * exercised the nested-scalar branch. The duplicate-value routing bug hid in exactly that
 * gap.
 */
import {
  applyAnswers,
  JourneyState,
  readPostedAnswers,
} from './journey-session';

const F = ['journeytype_radios_1'] as const;

describe('readPostedAnswers', () => {
  it('reads the nested shape Express produces for answers[field]', () => {
    // extended:true urlencoded parsing turns answers[x] into { answers: { x: … } }
    expect(
      readPostedAnswers({ answers: { journeytype_radios_1: 'Adult' } }, F),
    ).toEqual({ journeytype_radios_1: 'Adult' });
  });

  it('reads a literal flat key, in case a parser is configured non-extended', () => {
    expect(
      readPostedAnswers({ 'answers[journeytype_radios_1]': 'Adult' }, F),
    ).toEqual({ journeytype_radios_1: 'Adult' });
  });

  it('reads a bare field name', () => {
    expect(readPostedAnswers({ journeytype_radios_1: 'Adult' }, F)).toEqual({
      journeytype_radios_1: 'Adult',
    });
  });

  it('ignores fields not asked for on this page', () => {
    expect(
      readPostedAnswers({ answers: { some_other_field: 'x' } }, F),
    ).toEqual({});
  });

  it('drops empty and whitespace-only values rather than storing them', () => {
    // Storing '' would make a required field look answered.
    expect(readPostedAnswers({ answers: { journeytype_radios_1: '' } }, F)).toEqual({});
    expect(
      readPostedAnswers({ answers: { journeytype_radios_1: '   ' } }, F),
    ).toEqual({});
  });

  it('trims surrounding whitespace', () => {
    expect(
      readPostedAnswers({ answers: { journeytype_radios_1: '  Adult  ' } }, F),
    ).toEqual({ journeytype_radios_1: 'Adult' });
  });

  it('preserves multiple values as an array so the validator can reject them', () => {
    // Duplicated single-value fields must survive to validatePage(), which rejects them.
    // Collapsing to one value here would guess at intent and could misroute the journey.
    expect(
      readPostedAnswers({ answers: { journeytype_radios_1: ['Minor', 'Adult'] } }, F),
    ).toEqual({ journeytype_radios_1: ['Minor', 'Adult'] });
  });

  it('drops empty entries from an array but keeps the rest', () => {
    expect(
      readPostedAnswers({ answers: { journeytype_radios_1: ['', 'Adult', ''] } }, F),
    ).toEqual({ journeytype_radios_1: ['Adult'] });
  });

  it('returns nothing when an array is entirely empty values', () => {
    expect(
      readPostedAnswers({ answers: { journeytype_radios_1: ['', ''] } }, F),
    ).toEqual({});
  });

  it('keeps a composite object KEYED by part, not flattened', () => {
    // Flattening to an array loses which value belongs to which part, making per-part
    // validation impossible and stopping an error re-render from restoring each input.
    expect(
      readPostedAnswers({ answers: { dob: { day: '1', month: '2', year: '2010' } } }, [
        'dob',
      ]),
    ).toEqual({ dob: { day: '1', month: '2', year: '2010' } });
  });

  it('drops blank parts of a composite but keeps the keys of the rest', () => {
    expect(
      readPostedAnswers({ answers: { dob: { day: '1', month: '', year: '2010' } } }, [
        'dob',
      ]),
    ).toEqual({ dob: { day: '1', year: '2010' } });
  });

  it('returns nothing when every part of a composite is blank', () => {
    expect(
      readPostedAnswers({ answers: { dob: { day: '', month: '', year: '' } } }, ['dob']),
    ).toEqual({});
  });

  it('keeps address parts under their own keys', () => {
    expect(
      readPostedAnswers(
        {
          answers: {
            addr: { address_line_one: '1 Example Street', postcode: 'AA1 1AA' },
          },
        },
        ['addr'],
      ),
    ).toEqual({ addr: { address_line_one: '1 Example Street', postcode: 'AA1 1AA' } });
  });

  it('tolerates answers being a string rather than an object', () => {
    // A crafted request can send `answers=foo`. That must not throw.
    expect(() => readPostedAnswers({ answers: 'foo' }, F)).not.toThrow();
    expect(readPostedAnswers({ answers: 'foo' }, F)).toEqual({});
  });

  it('tolerates answers being null', () => {
    expect(readPostedAnswers({ answers: null }, F)).toEqual({});
  });

  it('tolerates an empty body', () => {
    expect(readPostedAnswers({}, F)).toEqual({});
  });

  it('does not allow a posted key to pollute the prototype', () => {
    // Express's qs parser strips __proto__, and this function only reads by known field name
    // into a fresh literal — but assert it, because a regression here is severe.
    readPostedAnswers(
      JSON.parse('{"answers":{"__proto__":{"polluted":true}}}'),
      F,
    );
    expect(({} as Record<string, unknown>)['polluted']).toBeUndefined();
  });

  it('coerces non-string scalars to strings', () => {
    expect(readPostedAnswers({ answers: { journeytype_radios_1: 42 } }, F)).toEqual({
      journeytype_radios_1: '42',
    });
  });
});

/**
 * Clearing an optional field must actually clear it (RERUN-4).
 *
 * The old writer was `Object.assign(state.answers, posted)`. Since `readPostedAnswers()` drops
 * empty values, a cleared field was simply ABSENT from `posted`, so the merge left the previous
 * value untouched — no code path in the service could delete an answer. Reproduced over HTTP: a
 * middle name entered, then submitted blank, stayed on the input and on check-answers.
 *
 * These tests are about `state` AFTER the write, not about what `readPostedAnswers()` returns. That
 * distinction is the bug: both halves were individually reasonable and wrong together.
 */
describe('applyAnswers', () => {
  const PAGE = ['ajnewname_text_1', 'ajnewname_text_2', 'ajnewname_text_3'];

  function stateWith(answers: Record<string, string>): JourneyState {
    return { answers: { ...answers }, visited: [] };
  }

  it('deletes a field the applicant cleared', () => {
    // THE defect. Absent from `posted` because it was blank, not because it was never asked.
    const state = stateWith({
      ajnewname_text_1: 'Alexandra',
      ajnewname_text_2: 'Withdrawn',
      ajnewname_text_3: 'Okonkwo',
    });
    applyAnswers(
      state,
      { ajnewname_text_1: 'Alexandra', ajnewname_text_3: 'Okonkwo' },
      PAGE,
    );
    expect(state.answers['ajnewname_text_2']).toBeUndefined();
    expect('ajnewname_text_2' in state.answers).toBe(false);
  });

  it('still stores and overwrites the fields that were answered', () => {
    // The merge's correct behaviour must survive: this is a replacement, not a delete-only pass.
    const state = stateWith({ ajnewname_text_1: 'Alex' });
    applyAnswers(state, { ajnewname_text_1: 'Alexandra' }, PAGE);
    expect(state.answers['ajnewname_text_1']).toBe('Alexandra');
  });

  it('never touches an answer belonging to a DIFFERENT page', () => {
    // What makes deletion safe. The journey branches, so a blanket "delete anything not in this
    // POST" would wipe the rest of the application — the adult route passes through pages the
    // minor route does not.
    const state = stateWith({
      journeytype_radios_1: 'Adult',
      applicantsaddress_address_1: 'kept',
      ajnewname_text_2: 'Withdrawn',
    });
    applyAnswers(state, {}, PAGE);
    expect(state.answers['ajnewname_text_2']).toBeUndefined();
    expect(state.answers['journeytype_radios_1']).toBe('Adult');
    expect(state.answers['applicantsaddress_address_1']).toBe('kept');
  });

  it('clears the free text when the applicant moves off "None of the above apply"', () => {
    // The second harm the reviewer produced: a record asserting Section 1 (1) while still
    // carrying the free text explaining why NO section applies. Two contradictory answers, both
    // rendered on check-answers.
    const state = stateWith({
      ajnationalityact_radios_1: 'None of the above apply',
      ajnationalityact_text_1: 'Section 99 special case',
    });
    applyAnswers(state, { ajnationalityact_radios_1: 'Section 1 (1)' }, [
      'ajnationalityact_radios_1',
      'ajnationalityact_text_1',
    ]);
    expect(state.answers['ajnationalityact_radios_1']).toBe('Section 1 (1)');
    expect(state.answers['ajnationalityact_text_1']).toBeUndefined();
  });

  it('deletes a composite the applicant emptied completely', () => {
    // Composites were already safe against the ORIGINAL bug — the parts branch rebuilds the
    // object rather than merging into it, so clearing one part removes it. Asserted anyway
    // because that safety is a property of `readPostedAnswers()`, and this writer must not
    // reintroduce the merge for objects.
    const state = stateWith({});
    state.answers['applicantsaddress_address_1'] = { city: 'Leeds' };
    applyAnswers(state, {}, ['applicantsaddress_address_1']);
    expect(state.answers['applicantsaddress_address_1']).toBeUndefined();
  });

  it('is a no-op for a page with no fields', () => {
    const state = stateWith({ journeytype_radios_1: 'Adult' });
    applyAnswers(state, {}, []);
    expect(state.answers).toEqual({ journeytype_radios_1: 'Adult' });
  });

  it('leaves uploads alone — evidence cannot be cleared by blanking text', () => {
    // Files live in `state.uploads`, never in `answers`, and no page mixes a multiupload field
    // with any other. Asserted because "clearing now deletes" is exactly the change that would
    // destroy an applicant's evidence if that separation ever stopped holding.
    const state: JourneyState = {
      answers: { ajnewname_text_2: 'Withdrawn' },
      visited: [],
      uploads: {
        ajuploadsupporting_multiupload_1: [
          { originalName: 'passport.pdf', mimeType: 'application/pdf', sizeBytes: 10 },
        ],
      },
    };
    applyAnswers(state, {}, [...PAGE, 'ajuploadsupporting_multiupload_1']);
    expect(state.uploads?.['ajuploadsupporting_multiupload_1']).toHaveLength(1);
  });

  it('round-trips with readPostedAnswers on a genuinely blank submission', () => {
    // The two functions together, because that pairing is where the defect lived. Neither
    // function was wrong on its own: one drops blanks, the other merged what remained.
    const state = stateWith({
      ajnewname_text_1: 'Alexandra',
      ajnewname_text_2: 'Withdrawn',
      ajnewname_text_3: 'Okonkwo',
    });
    const body = {
      answers: {
        ajnewname_text_1: 'Alexandra',
        ajnewname_text_2: '   ',
        ajnewname_text_3: 'Okonkwo',
      },
    };
    applyAnswers(state, readPostedAnswers(body, PAGE), PAGE);
    expect(state.answers['ajnewname_text_2']).toBeUndefined();
  });
});
