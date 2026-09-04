/**
 * The three enum maps, driven by the PAGE REGISTRY rather than by hand-written cases.
 *
 * answer-mapping.ts claims in its own header that "a change to an option's wording breaks a test
 * in this file rather than silently writing a null to the database". That was false for half the
 * values. Of the 12 option values across the three maps, 6 were exercised by no test at all —
 * `Widowed`, `Divorced/civil partnership dissolved`, `Single, never married…`, `British dependent
 * territories citizen`, `Section 11 (1)` and `Section 6 (1)`. Proved by mutation: changing
 * `Widowed: MaritalStatus.Widowed` to `MaritalStatus.DivorcedDissolved` left all 259 tests green,
 * so a widowed applicant would have been recorded as divorced, silently. Found in adversarial
 * review of Phase 3 (NEW-8).
 *
 * Two properties are asserted here, and taking the option lists FROM THE PAGES is what makes the
 * second one possible:
 *
 *   1. every option the applicant can choose maps to something — no undefined reaching Prisma;
 *   2. every option maps to a DISTINCT enum member — which is what catches a copy/paste of the
 *      wrong member, the failure a presence-only check sails past.
 *
 * A wording change on a page now fails here by name, in both directions: an option added to a
 * page with no map entry, and a map key that no longer matches any option.
 */
import {
  MaritalStatus,
  Nationality,
  NationalitySection,
} from '@prisma/client';

import { AJCURRENTSTATUS_PAGE } from '../journey/pages/adult-details.pages';
import {
  AJNATIONALITY_PAGE,
  AJNATIONALITYACT_PAGE,
} from '../journey/pages/shared-nationality.pages';
import { FieldDefinition, PageDefinition } from '../journey/page-definition';
import {
  MARITAL_STATUS_BY_ANSWER,
  NATIONALITY_BY_ANSWER,
  NATIONALITY_SECTION_BY_ANSWER,
} from './answer-mapping';

/** The option values a page actually offers, read from the field the map is keyed on. */
function optionsOf(page: PageDefinition, fieldName: string): string[] {
  const field = page.fields.find((f: FieldDefinition) => f.name === fieldName);
  if (!field?.options) {
    throw new Error(`${page.slug} has no options on ${fieldName}`);
  }
  return field.options.map((o) => o.value);
}

const CASES: {
  name: string;
  options: string[];
  map: Record<string, string>;
}[] = [
  {
    name: 'MARITAL_STATUS_BY_ANSWER',
    options: optionsOf(AJCURRENTSTATUS_PAGE, 'ajcurrentstatus_radios_1'),
    map: MARITAL_STATUS_BY_ANSWER,
  },
  {
    name: 'NATIONALITY_BY_ANSWER',
    options: optionsOf(AJNATIONALITY_PAGE, 'ajnationality_radios_1'),
    map: NATIONALITY_BY_ANSWER,
  },
  {
    name: 'NATIONALITY_SECTION_BY_ANSWER',
    options: optionsOf(AJNATIONALITYACT_PAGE, 'ajnationalityact_radios_1'),
    map: NATIONALITY_SECTION_BY_ANSWER,
  },
];

describe.each(CASES)('$name', ({ options, map }) => {
  it.each(options)('maps the offered option %p to an enum member', (option) => {
    // The page validator rejects any answer outside the options, so this set is exactly what can
    // reach the map. An unmapped option writes undefined — Prisma then omits the column and the
    // case arrives with a null where the applicant gave an answer.
    expect(map[option]).toBeDefined();
  });

  it('maps every option to a DISTINCT member, so no two answers collide', () => {
    // The mutation that survived 259 tests was not a missing entry, it was a wrong one:
    // Widowed → DivorcedDissolved. Presence alone cannot see that; distinctness can.
    const mapped = options.map((o) => map[o]);
    expect(new Set(mapped).size).toBe(options.length);
  });

  it('has no key that is not an option on the page any more', () => {
    // The other direction: a page's wording changes, the old key lingers, and the new wording
    // silently maps to nothing. Without this the map looks complete while being unreachable.
    expect(Object.keys(map).sort()).toEqual([...options].sort());
  });
});

/**
 * Named members, pinned once.
 *
 * The registry-driven tests above prove the maps are total and injective — but an injective map
 * onto the WRONG members passes all three. These three assertions anchor the values a caseworker
 * reads, chosen as the ones whose confusion is most consequential.
 */
describe('the members most costly to confuse', () => {
  it('does not record a widowed applicant as divorced', () => {
    expect(MARITAL_STATUS_BY_ANSWER['Widowed']).toBe(MaritalStatus.Widowed);
    expect(MARITAL_STATUS_BY_ANSWER['Divorced/civil partnership dissolved']).toBe(
      MaritalStatus.DivorcedDissolved,
    );
  });

  it('distinguishes the two British citizenships', () => {
    expect(NATIONALITY_BY_ANSWER['British citizen']).toBe(
      Nationality.BritishCitizen,
    );
    expect(NATIONALITY_BY_ANSWER['British dependent territories citizen']).toBe(
      Nationality.BritishDependantTerritoriesCitizen,
    );
  });

  it('keeps each Act section on its own member', () => {
    // These determine which statutory route a case is assessed under. A swap here is a legal
    // error, not a display one.
    expect(NATIONALITY_SECTION_BY_ANSWER['Section 1 (1)']).toBe(
      NationalitySection.Section1,
    );
    expect(NATIONALITY_SECTION_BY_ANSWER['Section 6 (1)']).toBe(
      NationalitySection.Section6,
    );
    expect(NATIONALITY_SECTION_BY_ANSWER['Section 11 (1)']).toBe(
      NationalitySection.Section11,
    );
    expect(NATIONALITY_SECTION_BY_ANSWER['Section 37 (1)']).toBe(
      NationalitySection.Section37,
    );
    expect(NATIONALITY_SECTION_BY_ANSWER['None of the above apply']).toBe(
      NationalitySection.NoneOfTheAbove,
    );
  });
});
