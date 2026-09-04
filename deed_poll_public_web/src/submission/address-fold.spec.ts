/**
 * Line 2 and county share ONE column, so their COMBINED length is a constraint in its own right.
 *
 * Two individually-valid 100-character parts folded to 202 characters into `parentAddress2
 * VarChar(100)` and failed at submission with an unrecoverable 500 — the applicant retried three
 * times, the failure page named no field, and the county box was still prefilled. Found in the
 * Phase 3 re-review (RERUN-3).
 *
 * `FIELD_BOUNDS` (the NEW-3 machinery) structurally could not catch this: it bounds a FIELD, and
 * this constraint is on a CONCATENATION of two fields that are each within their own bound. So the
 * property under test here is not "the parts are bounded" — `field-bounds.spec.ts` owns that — but
 * that **the string the mapper writes to the column is bounded**, and that the validator bounds the
 * same string on a page the applicant can still fix.
 */
import {
  ADDRESS_FOLD_CONTENT_LIMIT,
  ADDRESS_FOLD_LIMIT,
  ADDRESS_FOLD_SEPARATOR,
  flattenAddress,
  foldAddressLineTwo,
} from './answer-mapping';
import { ADDRESS_PARTS } from '../journey/page-definition';

describe('foldAddressLineTwo', () => {
  it('joins line 2 and county with the separator the limit accounts for', () => {
    expect(foldAddressLineTwo('Flat 4', 'West Yorkshire')).toBe(
      `Flat 4${ADDRESS_FOLD_SEPARATOR}West Yorkshire`,
    );
  });

  it('keeps either part alone, with no stray separator', () => {
    expect(foldAddressLineTwo('Flat 4', null)).toBe('Flat 4');
    expect(foldAddressLineTwo(null, 'West Yorkshire')).toBe('West Yorkshire');
  });

  it('is null when neither part is given, rather than an empty string', () => {
    // An empty string would occupy the column and read as "line 2 is blank" instead of absent.
    expect(foldAddressLineTwo(null, null)).toBeNull();
  });
});

describe('the fold limit is consistent with what it protects', () => {
  it('is at or under the narrowest column the folded value reaches', () => {
    // parentAddress2 is VarChar(100) — schema.prisma:207. applicantAddress2 is unbounded text, so
    // one limit satisfying the narrowest cannot drift apart from the columns.
    expect(ADDRESS_FOLD_LIMIT).toBeLessThanOrEqual(100);
  });

  it('leaves room for the separator, so the two parts plus it fit the column', () => {
    const a = 'A'.repeat(Math.floor(ADDRESS_FOLD_CONTENT_LIMIT / 2));
    const b = 'B'.repeat(ADDRESS_FOLD_CONTENT_LIMIT - a.length);
    expect((foldAddressLineTwo(a, b) as string).length).toBeLessThanOrEqual(
      ADDRESS_FOLD_LIMIT,
    );
  });

  it('is REACHABLE by two individually valid parts, which is why it exists', () => {
    // The falsifiable core of RERUN-3. If the per-part limits were ever tightened enough that two
    // maximal parts could not overflow the column, this rule would be dead code — and this test
    // would say so rather than leaving it to be assumed either way.
    const lineTwo = ADDRESS_PARTS.find((p) => p.key === 'address_line_two');
    const county = ADDRESS_PARTS.find((p) => p.key === 'county');
    const worstCase =
      (lineTwo?.maxLength ?? 0) +
      ADDRESS_FOLD_SEPARATOR.length +
      (county?.maxLength ?? 0);
    expect(worstCase).toBeGreaterThan(ADDRESS_FOLD_LIMIT);
  });
});

describe('flattenAddress folds through the same function', () => {
  it('produces the folded value for the column, not the raw parts', () => {
    // Guards against the mapper and the validator drifting onto different strings: if
    // flattenAddress stopped using foldAddressLineTwo, the validator would bound one string and
    // the database would receive another.
    const parts = {
      address_line_one: '12 Cedar Road',
      address_line_two: 'Flat 4',
      city: 'Leeds',
      county: 'West Yorkshire',
      postcode: 'LS1 4AB',
      country: 'England',
    };
    expect(flattenAddress(parts).address2).toBe(
      foldAddressLineTwo('Flat 4', 'West Yorkshire'),
    );
  });

  it('never writes more than the column accepts for two maximal valid parts', () => {
    // The exact RERUN-3 input: both parts at their per-part limit, both individually accepted.
    const lineTwo = 'B'.repeat(
      ADDRESS_PARTS.find((p) => p.key === 'address_line_two')?.maxLength ?? 100,
    );
    const county = 'C'.repeat(
      ADDRESS_PARTS.find((p) => p.key === 'county')?.maxLength ?? 100,
    );
    // The mapper still folds honestly — it is the VALIDATOR that must refuse this input, because
    // silently truncating an address the deed is posted to would be worse than an error. What this
    // asserts is that such a value is over the limit, i.e. that the validator has something to
    // catch; page-validator.spec.ts asserts that it does catch it.
    const folded = flattenAddress({
      address_line_one: '1 High Street',
      address_line_two: lineTwo,
      city: 'York',
      county,
      postcode: 'YO1 1AA',
      country: 'England',
    }).address2 as string;
    expect(folded.length).toBeGreaterThan(ADDRESS_FOLD_LIMIT);
  });
});
