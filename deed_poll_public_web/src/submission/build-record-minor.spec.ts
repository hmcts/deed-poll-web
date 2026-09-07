/**
 * The minor path, in its own file per the split-at-~20-cases rule.
 *
 * This branch is where the D2 columns earn their existence: before them, the parent's
 * relationship, the parent's whole address and both second-parent answers were collected by the
 * captured service and then discarded. Each is asserted here so a regression shows up as a lost
 * answer rather than as a null a caseworker has to notice.
 */
import {
  DeedPollType,
  MaritalStatus,
  Nationality,
  NationalitySection,
} from '@prisma/client';

import { Answers, JourneyState } from '../journey/journey-session';
import { buildRecord } from './build-record';

const SUBMITTED_AT = new Date('2026-08-05T09:30:00Z');

function stateWith(answers: Answers): JourneyState {
  return { answers, visited: [], uploads: {} };
}

/** A complete minor journey with one person holding parental responsibility. */
const MINOR_ANSWERS: Answers = {
  journeytype_radios_1: 'Minor',
  parentsdetails_text_5: 'Naomi',
  parentsdetails_text_6: 'Grace',
  parentsdetails_text_4: 'Adeyemi',
  parentsdetails_text_2: 'Mother',
  parentsdetails_address_1: {
    address_line_one: '8 Willow Close',
    city: 'Bristol',
    postcode: 'BS1 5TR',
    country: 'England',
  },
  parentsdetails_radios_1: 'No',
  minorsnewname_text_1: 'Ayo',
  minorsnewname_text_2: 'Daniel',
  minorsnewname_text_3: 'Adeyemi',
  minorsoldname_text_1: 'Ayodele',
  minorsoldname_text_3: 'Brown',
  minorsmaritalstatus_radios_1: 'No',
  minorsdateofbirthandstatus_number_1: '9',
  minorsdateofbirthandstatus_date_1: { day: '14', month: '3', year: '2017' },
  minorsdateofbirthandstatus_radios_1: 'No',
  ajnationality_radios_1: 'Commonwealth citizen',
  ajnationalityact_radios_1: 'Section 37 (1)',
  onbehalfofminordeclaration_checkboxes_1: ['agreed'],
  ajconsent_checkboxes_1: ['agreed'],
  submittersemailaddress_email_1: 'naomi.adeyemi@example.com',
  contacttelephonenumber_number_1: '0117 496 0123',
};

describe('buildRecord — minor journey', () => {
  const record = buildRecord(stateWith(MINOR_ANSWERS), SUBMITTED_AT);

  it('classifies the case as a Minor deed poll', () => {
    expect(record.type).toBe(DeedPollType.Minor);
  });

  it("takes the name columns from the MINOR's pages, not the parent's", () => {
    // Both journeys write the same columns: the deed is about one person's name change either
    // way. Reading the parent's name here would rename the wrong person.
    expect(record.newForename).toBe('Ayo');
    expect(record.newMiddleName).toBe('Daniel');
    expect(record.newSurname).toBe('Adeyemi');
    expect(record.oldForename).toBe('Ayodele');
    expect(record.oldSurname).toBe('Brown');
  });

  it('nulls the old middle name the minor journey left blank', () => {
    expect(record.oldMiddleName).toBeNull();
  });

  it("stores the minor's age and date of birth", () => {
    expect(record.ageOfMinor).toBe(9);
    expect(record.minorDateOfBirth).toEqual(new Date('2017-03-14T12:00:00Z'));
  });

  it('stores a date of birth at UTC midday so it cannot shift a day', () => {
    // A date-only value at 00:00 UTC renders as the PREVIOUS day anywhere behind UTC, and this
    // is a date of birth on a legal document.
    const dob = record.minorDateOfBirth as Date;
    expect(dob.getUTCHours()).toBe(12);
    expect(dob.getUTCDate()).toBe(14);
  });

  it("joins the parent's name into the single `parents` column", () => {
    expect(record.parents).toBe('Naomi Grace Adeyemi');
  });

  it('stores the parent relationship that previously had nowhere to go (D2)', () => {
    expect(record.parentRelationship).toBe('Mother');
  });

  it("stores the parent's address, previously discarded entirely (D2)", () => {
    expect(record.parentAddress1).toBe('8 Willow Close');
    expect(record.parentTownCity).toBe('Bristol');
    expect(record.parentPostcode).toBe('BS1 5TR');
    // Country maps only for the parent group — the one place the schema has a country column.
    expect(record.parentCountry).toBe('England');
  });

  it("does not write the parent's address into the applicant address columns", () => {
    // The minor has no address of their own in the captured service. Writing the parent's into
    // the applicant columns would make a minor case indistinguishable from an adult one.
    expect(record.applicantAddress1).toBeNull();
    expect(record.applicantPostcode).toBeNull();
  });

  it('forces marital status to Single on the minor path', () => {
    // The minor journey asks a Yes/No eligibility question, not a status — and "Yes" routes to
    // the adult journey (spec edge E8), so a minor record reaching here is always Single. This
    // matches power_app_nest's create-time default for a minor.
    expect(record.maritalStatus).toBe(MaritalStatus.Single);
  });

  it('records the citizenship subject as the minor (MIN-6)', () => {
    // The captured minor journey assesses the MINOR's citizenship while every hint on those
    // screens says "Applicant" (spec defect D6), so the stored value was ambiguous — a
    // caseworker could not tell which person had been assessed.
    expect(record.nationalitySubject).toBe('minor');
    expect(record.nationality).toBe(Nationality.CommonwealthCitizen);
    expect(record.nationalitySection).toBe(NationalitySection.Section37);
  });

  it('leaves the second-parent columns null when there is only one', () => {
    expect(record.secondParentName).toBeNull();
    expect(record.secondParentRelationship).toBeNull();
  });
});

describe('buildRecord — minor with a second person holding parental responsibility', () => {
  const record = buildRecord(
    stateWith({
      ...MINOR_ANSWERS,
      parentsdetails_radios_1: 'Yes',
      additionalparentdetails_text_1: 'Tobias',
      additionalparentdetails_text_2: 'Lee',
      additionalparentdetails_text_3: 'Brown',
      additionalparentdetails_text_4: 'Father',
    }),
    SUBMITTED_AT,
  );

  it('stores both second-parent answers, previously collected then discarded (D2)', () => {
    expect(record.secondParentName).toBe('Tobias Lee Brown');
    expect(record.secondParentRelationship).toBe('Father');
  });

  it('leaves the first parent unchanged', () => {
    expect(record.parents).toBe('Naomi Grace Adeyemi');
    expect(record.parentRelationship).toBe('Mother');
  });
});

describe('buildRecord — a 16 or 17 year old minor', () => {
  it('stores the age without changing how the record is classified', () => {
    // The consent-letter page this inserts affects uploads, not columns.
    const record = buildRecord(
      stateWith({
        ...MINOR_ANSWERS,
        minorsdateofbirthandstatus_number_1: '17',
        minorsdateofbirthandstatus_date_1: { day: '2', month: '11', year: '2008' },
        minorsdateofbirthandstatus_radios_1: 'Yes',
      }),
      SUBMITTED_AT,
    );
    expect(record.ageOfMinor).toBe(17);
    expect(record.type).toBe(DeedPollType.Minor);
  });
});

describe('buildRecord — incomplete composites', () => {
  it('nulls a date of birth missing its year rather than inventing one', () => {
    // page-validator.ts already rejects this, so it is unreachable through the journey. Asserted
    // because a partial composite reaching a Date constructor is how an epoch date gets stored.
    const record = buildRecord(
      stateWith({
        ...MINOR_ANSWERS,
        minorsdateofbirthandstatus_date_1: { day: '14', month: '3' },
      }),
      SUBMITTED_AT,
    );
    expect(record.minorDateOfBirth).toBeNull();
  });

  it('nulls the age when the answer is absent', () => {
    const answers = { ...MINOR_ANSWERS };
    delete answers['minorsdateofbirthandstatus_number_1'];
    const record = buildRecord(stateWith(answers), SUBMITTED_AT);
    expect(record.ageOfMinor).toBeNull();
  });

  it.each(['2 5', '1 0', 'x', ''])(
    'nulls the age rather than writing NaN when the stored answer is %p',
    (v) => {
      // Same reasoning as the partial date above: `page-validator.ts` now rejects these, so this
      // is unreachable through the journey TODAY. Asserted because a session cookie created
      // BEFORE the RERUN-2 fix can still hold "2 5", and `Number()` on it yields NaN — which
      // Prisma writes as NULL silently rather than erroring. A null age is the same outcome, but
      // reached deliberately instead of by an arithmetic accident, and it is the mapper's job to
      // guarantee it: `toDate()` already guards its own output this way.
      const record = buildRecord(
        stateWith({ ...MINOR_ANSWERS, minorsdateofbirthandstatus_number_1: v }),
        SUBMITTED_AT,
      );
      expect(record.ageOfMinor).toBeNull();
      expect(Number.isNaN(record.ageOfMinor as unknown as number)).toBe(false);
    },
  );
});

/**
 * Spec edge E8 — the married minor, who is an ELIGIBILITY EXIT, not a minor case.
 *
 * Answering "Yes" on /minorsmaritalstatus routes to /ajyourself, so the applicant goes on to
 * complete the ADULT journey. But E8 changes the page route only: `journeytype_radios_1` stays
 * `Minor`. Reading that answer alone therefore classified the case Minor and took the name
 * columns from the `minors*` pages the applicant abandoned — writing an adult application's
 * record with null names, `maritalStatus: Single` for someone who had just said they were
 * married, and `ageOfMinor: null`.
 *
 * A comment in build-record.ts asserted this was unreachable. It was not. Found in adversarial
 * review of Phase 3 (NEW-6).
 */
describe('buildRecord — a married minor takes the adult exit (E8)', () => {
  /** Answered the minor pages, said "Yes" to married, then completed the adult journey. */
  const record = buildRecord(
    stateWith({
      ...MINOR_ANSWERS,
      minorsmaritalstatus_radios_1: 'Yes',
      // The adult journey they were routed into.
      ajyourself_radios_1: 'Yes, I am changing my own name',
      ajnewname_text_1: 'Ayo',
      ajnewname_text_3: 'Adeyemi',
      ajoldname_text_1: 'Ayodele',
      ajoldname_text_3: 'Brown',
      applicantsaddress_address_1: {
        address_line_one: '8 Willow Close',
        city: 'Bristol',
        postcode: 'BS1 5TR',
        country: 'England',
      },
      ajcurrentstatus_radios_1: 'Married/civil partnership',
    }),
    SUBMITTED_AT,
  );

  it('classifies the case as an Adult deed poll, matching the journey completed', () => {
    expect(record.type).toBe(DeedPollType.Adult);
  });

  it('records the marital status the applicant actually gave, never Single', () => {
    // The specific harm: someone who has just declared they are married recorded as single, on
    // a legal document, with no error anywhere.
    expect(record.maritalStatus).toBe(MaritalStatus.MarriedCivilPartnership);
  });

  it('takes the names from the adult pages the applicant completed', () => {
    expect(record.newForename).toBe('Ayo');
    expect(record.oldSurname).toBe('Brown');
  });

  it("stores the applicant's own address, which the minor path never collects", () => {
    expect(record.applicantAddress1).toBe('8 Willow Close');
  });

  it('leaves ageOfMinor null and names the applicant as the citizenship subject', () => {
    expect(record.ageOfMinor).toBeNull();
    expect(record.minorDateOfBirth).toBeNull();
    expect(record.nationalitySubject).toBe('applicant');
  });
});
