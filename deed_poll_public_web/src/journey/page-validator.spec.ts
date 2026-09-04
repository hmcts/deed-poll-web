/**
 * Composite validation: address and date.
 *
 * Written after adversarial review of Phase 1 found the composite branch `continue`d before
 * every content rule the scalar path applies — so address lines were unbounded all the way into
 * Postgres, and a date of 99/99/99999 was accepted.
 */
import { validatePage } from './page-validator';
import { PageDefinition } from './page-definition';
import { Answers } from './journey-session';

const addressPage: PageDefinition = {
  slug: '/t',
  title: 'T',
  pageType: 'singlequestion',
  backLink: null,
  fields: [
    { name: 'addr', type: 'address', legend: 'Your address', required: true },
  ],
  next: () => '/t',
};

const datePage: PageDefinition = {
  slug: '/d',
  title: 'D',
  pageType: 'singlequestion',
  backLink: null,
  fields: [
    { name: 'dob', type: 'date', legend: 'Date of birth', required: true },
  ],
  next: () => '/d',
};

const addr = (parts: Record<string, string>): Answers => ({ addr: parts });
const dob = (parts: Record<string, string>): Answers => ({ dob: parts });

const FULL = {
  address_line_one: '1 Example Street',
  city: 'Exampleton',
  postcode: 'AA1 1AA',
  country: 'United Kingdom',
};

describe('address validation', () => {
  it('accepts a complete address', () => {
    expect(validatePage(addressPage, addr(FULL)).valid).toBe(true);
  });

  it('rejects an entirely empty required address', () => {
    const r = validatePage(addressPage, {});
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toBe('Enter your address');
  });

  it('rejects an address with only a postcode', () => {
    // Presence of the object is not enough — the parts that matter must be there.
    const r = validatePage(addressPage, addr({ postcode: 'AA1 1AA' }));
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/address line 1/i);
  });

  it('rejects an address with only a town', () => {
    const r = validatePage(addressPage, addr({ city: 'Exampleton' }));
    expect(r.valid).toBe(false);
  });

  it('names only the parts that are actually missing', () => {
    const r = validatePage(
      addressPage,
      addr({ address_line_one: '1 Example Street', city: 'Exampleton' }),
    );
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/postcode/i);
    expect(r.errors[0]?.text).toMatch(/country/i);
    // Already given, so must not be named.
    expect(r.errors[0]?.text).not.toMatch(/address line 1/i);
  });

  it('does not require optional parts', () => {
    // Must actually OMIT line 2 and county — an earlier version passed the complete FULL
    // address, making this a duplicate of "accepts a complete address" rather than a test of
    // optionality. Caught in adversarial review of Phase 1.
    const withoutOptional = {
      address_line_one: '1 Example Street',
      city: 'Exampleton',
      postcode: 'AA1 1AA',
      country: 'United Kingdom',
    };
    expect('address_line_two' in withoutOptional).toBe(false);
    expect('county' in withoutOptional).toBe(false);
    expect(validatePage(addressPage, addr(withoutOptional)).valid).toBe(true);
  });

  it('rejects an over-long address line', () => {
    // Previously unbounded: the composite branch skipped the length check entirely.
    const r = validatePage(
      addressPage,
      addr({ ...FULL, address_line_one: 'x'.repeat(101) }),
    );
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/100 characters or fewer/);
  });

  it('rejects an over-long postcode', () => {
    const r = validatePage(addressPage, addr({ ...FULL, postcode: 'x'.repeat(11) }));
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/10 characters or fewer/);
  });

  it('anchors the error at the first address input', () => {
    const r = validatePage(addressPage, {});
    expect(r.errors[0]?.href).toBe('#addr-address_line_one');
  });

  // ---- Line 2 + county share one column (RERUN-3) ---------------------------------------
  // Both parts can be individually valid and still overflow: 100 + ', ' + 100 = 202 characters
  // into `parentAddress2 VarChar(100)`, which failed at submission with an unrecoverable 500 on a
  // page naming no field. FIELD_BOUNDS could not catch it — it bounds a field, and this is a bound
  // on a concatenation. See answer-mapping.ts, foldAddressLineTwo().

  it('rejects line 2 and county that are individually valid but too long TOGETHER', () => {
    const r = validatePage(
      addressPage,
      addr({
        ...FULL,
        address_line_two: 'B'.repeat(100),
        county: 'C'.repeat(100),
      }),
    );
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/line 2 and county/i);
    expect(r.errors[0]?.text).toMatch(/98 characters or fewer in total/);
  });

  it('names BOTH fields, since either can be shortened', () => {
    // A message naming only one would be arbitrary, and the applicant has no way of knowing the
    // two are stored together.
    const r = validatePage(
      addressPage,
      addr({ ...FULL, address_line_two: 'B'.repeat(60), county: 'C'.repeat(60) }),
    );
    expect(r.errors[0]?.text).toMatch(/line 2/i);
    expect(r.errors[0]?.text).toMatch(/county/i);
  });

  it('accepts the pair at exactly the limit', () => {
    // 98 characters of content + a 2-character separator = the 100 the column holds. Off-by-one
    // here would reject an address that fits.
    const r = validatePage(
      addressPage,
      addr({ ...FULL, address_line_two: 'B'.repeat(49), county: 'C'.repeat(49) }),
    );
    expect(r.valid).toBe(true);
  });

  it('rejects the pair one character over the limit', () => {
    const r = validatePage(
      addressPage,
      addr({ ...FULL, address_line_two: 'B'.repeat(50), county: 'C'.repeat(49) }),
    );
    expect(r.valid).toBe(false);
  });

  it('says nothing about county when the applicant entered none', () => {
    // A long line 2 on its own is within its own part limit and fits the column, so the combined
    // rule must stay silent — an applicant who left county blank must never see it mentioned.
    const r = validatePage(
      addressPage,
      addr({ ...FULL, address_line_two: 'B'.repeat(100) }),
    );
    expect(r.valid).toBe(true);
  });

  it('still reports the PER-PART error first when a part is itself too long', () => {
    // Both rules are broken here. The per-part message is the actionable one — it names a single
    // field and a single number — so the combined rule must not pre-empt it.
    const r = validatePage(
      addressPage,
      addr({ ...FULL, address_line_two: 'B'.repeat(101), county: 'C'.repeat(101) }),
    );
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/100 characters or fewer/);
    expect(r.errors[0]?.text).not.toMatch(/in total/);
    // And exactly one message, not both rules firing at once.
    expect(r.errors).toHaveLength(1);
  });
});

describe('date validation', () => {
  it('accepts a real past date', () => {
    expect(validatePage(datePage, dob({ day: '1', month: '2', year: '2010' })).valid).toBe(
      true,
    );
  });

  it('rejects a missing date', () => {
    expect(validatePage(datePage, {}).valid).toBe(false);
  });

  it('rejects a partial date', () => {
    expect(validatePage(datePage, dob({ day: '1', year: '2010' })).valid).toBe(false);
  });

  it('rejects a non-numeric day', () => {
    const r = validatePage(datePage, dob({ day: 'x', month: '2', year: '2010' }));
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/real day/);
  });

  it('rejects day 99', () => {
    // Previously accepted: no range check ran on composites.
    const r = validatePage(datePage, dob({ day: '99', month: '2', year: '2010' }));
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/real day/);
  });

  it('rejects month 13', () => {
    const r = validatePage(datePage, dob({ day: '1', month: '13', year: '2010' }));
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/real month/);
  });

  it('rejects a 5-digit year', () => {
    const r = validatePage(datePage, dob({ day: '1', month: '2', year: '12345' }));
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/real year/);
  });

  it('rejects 31 February — an impossible calendar date', () => {
    // Date() rolls this over to 3 March, so a naive constructor check would accept it.
    const r = validatePage(datePage, dob({ day: '31', month: '2', year: '2010' }));
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/real date/);
  });

  it('accepts 29 February in a leap year', () => {
    expect(
      validatePage(datePage, dob({ day: '29', month: '2', year: '2020' })).valid,
    ).toBe(true);
  });

  it('rejects 29 February in a non-leap year', () => {
    expect(
      validatePage(datePage, dob({ day: '29', month: '2', year: '2021' })).valid,
    ).toBe(false);
  });

  it('rejects a future date of birth', () => {
    const r = validatePage(datePage, dob({ day: '1', month: '1', year: '2099' }));
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/in the past/);
  });

  it('anchors the error at the day input', () => {
    const r = validatePage(datePage, dob({ day: '99', month: '2', year: '2010' }));
    expect(r.errors[0]?.href).toBe('#dob-day');
  });
});

describe("the minor's age cap", () => {
  const agePage: PageDefinition = {
    slug: '/a',
    title: 'A',
    pageType: 'singlequestion',
    backLink: null,
    fields: [
      { name: 'age', type: 'number', label: "Minor's age", required: true, max: 17 },
    ],
    next: () => '/a',
  };

  it.each(['0', '1', '17'])('accepts %s', (v) => {
    expect(validatePage(agePage, { age: v }).valid).toBe(true);
  });

  it.each(['18', '100'])('rejects %s as above the cap', (v) => {
    const r = validatePage(agePage, { age: v });
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/17 or lower/);
  });

  it.each(['-1', '17.5', '17abc', 'x'])('rejects %s as not a whole number', (v) => {
    expect(validatePage(agePage, { age: v }).valid).toBe(false);
  });

  // ---- Internal whitespace defeated both checks (RERUN-2) --------------------------------
  // The numeric check stripped whitespace before testing, so "2 5" looked like a number; the cap
  // check did not, so it compared `Number("2 5")` — NaN — against 17, and `NaN > 17` is false.
  // Both checks passed, and Prisma wrote the NaN as NULL: a case filed as Minor with no age to
  // contradict it. Now both read ONE parsed value, so they cannot disagree. See parseWholeNumber().

  it.each(['2 5', '1 0', '9 9 9', '1\t7'])(
    'rejects %s, which passed BOTH checks while being neither a number nor under the cap',
    (v) => {
      const r = validatePage(agePage, { age: v });
      expect(r.valid).toBe(false);
      expect(r.errors[0]?.text).toMatch(/must be a number/);
    },
  );

  it('still accepts an age the applicant padded with spaces', () => {
    // Surrounding whitespace is a typing artefact and carries no ambiguity — `readPostedAnswers()`
    // already trims it before the validator ever sees it. Only INTERNAL whitespace makes the value
    // two numbers, so tightening this must not start rejecting " 5 ".
    expect(validatePage(agePage, { age: ' 5 ' }).valid).toBe(true);
  });

  it('reports "must be a number", not the cap, for a spaced value that looks over the cap', () => {
    // "1 8" is not a number at all, so the numeric message is the honest one. Recorded because the
    // tempting fix — strip in BOTH checks — would instead read this as 18 and report the cap, i.e.
    // silently decide the applicant meant eighteen rather than a fat-fingered 1 and 8.
    const r = validatePage(agePage, { age: '1 8' });
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toMatch(/must be a number/);
    expect(r.errors[0]?.text).not.toMatch(/17 or lower/);
  });

  it('never accepts a value the mapper would turn into NaN', () => {
    // The property, rather than the literals above: whatever the validator accepts for a number
    // field, `Number()` must convert to a real integer. This is what actually failed — the two
    // checks agreeing about the CHARACTERS is not the point, agreeing about the VALUE is.
    const candidates = [
      '2 5',
      '1 0',
      ' 5 ',
      '17',
      '0',
      '9 9 9',
      '1\t7',
      ' 5',
      '1_7',
      '1e1',
      '+5',
      '5.',
      '',
      ' 5',
    ];
    const accepted = candidates.filter((v) => validatePage(agePage, { age: v }).valid);
    // Guards against a vacuous pass: if nothing is accepted the loop below proves nothing.
    expect(accepted.length).toBeGreaterThan(0);
    for (const v of accepted) {
      expect(Number.isInteger(Number(v))).toBe(true);
    }
  });
});

describe('mustBePast is per-field, not hard-coded', () => {
  const futurePage: PageDefinition = {
    slug: '/f',
    title: 'F',
    pageType: 'singlequestion',
    backLink: null,
    fields: [
      {
        name: 'when',
        type: 'date',
        legend: 'Date of hearing',
        required: true,
        mustBePast: false,
      },
    ],
    next: () => '/f',
  };

  it('accepts a future date when the field permits it', () => {
    // Guards the landmine: hard-coding "must be in the past" would silently reject a
    // forward-looking date on some later page.
    const r = validatePage(futurePage, {
      when: { day: '1', month: '1', year: '2099' },
    });
    expect(r.valid).toBe(true);
  });

  it('still rejects an impossible future date', () => {
    const r = validatePage(futurePage, {
      when: { day: '31', month: '2', year: '2099' },
    });
    expect(r.valid).toBe(false);
  });
});

describe('requiredWhen — conditional requirement', () => {
  const actPage: PageDefinition = {
    slug: '/act',
    title: 'Act',
    pageType: 'multiplequestions',
    backLink: null,
    fields: [
      {
        name: 'section',
        type: 'radios',
        legend: 'Please choose a section',
        required: true,
        options: [
          { value: 'Section 1 (1)', text: 'Section 1 (1)' },
          { value: 'None of the above apply', text: 'None of the above apply' },
        ],
      },
      {
        name: 'other',
        type: 'text',
        label: 'If none of the above apply (optional)',
        required: false,
        requiredWhen: { field: 'section', hasValue: ['None of the above apply'] },
        errorMessage: 'Enter which section applies',
      },
    ],
    next: () => '/act',
  };

  it('leaves the text field optional when a real section is chosen', () => {
    expect(validatePage(actPage, { section: 'Section 1 (1)' }).valid).toBe(true);
  });

  it('requires the text field when the escape hatch is chosen', () => {
    // Integrity I-1: otherwise a record submits with NO citizenship section at all.
    const r = validatePage(actPage, { section: 'None of the above apply' });
    expect(r.valid).toBe(false);
    expect(r.errors[0]?.text).toBe('Enter which section applies');
  });

  it('accepts the escape hatch once an explanation is given', () => {
    const r = validatePage(actPage, {
      section: 'None of the above apply',
      other: 'Section 4B',
    });
    expect(r.valid).toBe(true);
  });

  it('does not require the text field when the trigger field is unanswered', () => {
    // The radio's own required check reports that; the text field must not pile on a second,
    // unrelated error.
    const r = validatePage(actPage, {});
    expect(r.errors).toHaveLength(1);
    expect(r.errors[0]?.href).toBe('#section');
  });
});
