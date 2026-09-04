/**
 * buildRecord() maps 43 spec-named answers onto ~40 Dynamics-derived columns. It is pure, so
 * every branch is testable without a database — and it is the part of Phase 3 most likely to be
 * silently wrong, because a mis-mapped field writes a null rather than raising anything.
 *
 * Seeds are built from the SPEC field names the page definitions declare, so a renamed field
 * fails here rather than quietly dropping an answer (the class of bug that cost power_app_nest a
 * silently-null `newForename` — see project memory).
 */
import {
  DeedPollState,
  DeedPollType,
  MaritalStatus,
  Nationality,
  NationalitySection,
  PostCounter,
} from '@prisma/client';

import { Answers, JourneyState } from '../journey/journey-session';
import { buildRecord, INITIAL_STATE } from './build-record';

const SUBMITTED_AT = new Date('2026-08-05T09:30:00Z');

function stateWith(answers: Answers): JourneyState {
  return { answers, visited: [], uploads: {} };
}

/** A complete adult own-name journey, as the session holds it after check-answers. */
const ADULT_ANSWERS: Answers = {
  journeytype_radios_1: 'Adult',
  ajyourself_radios_1: 'Yes, I am changing my own name',
  ajnewname_text_1: 'Alexandra',
  ajnewname_text_2: 'Jane',
  ajnewname_text_3: 'Okonkwo',
  ajoldname_text_1: 'Alexander',
  ajoldname_text_2: 'John',
  ajoldname_text_3: 'Smith',
  applicantsaddress_address_1: {
    address_line_one: '12 Cedar Road',
    address_line_two: 'Flat 4',
    city: 'Leeds',
    county: 'West Yorkshire',
    postcode: 'LS1 4AB',
    country: 'England',
  },
  ajcurrentstatus_radios_1: 'Married/civil partnership',
  ajnationality_radios_1: 'British citizen',
  ajnationalityact_radios_1: 'Section 1 (1)',
  ajconsent_checkboxes_1: ['By ticking this box, I declare that all the information provided is true and documents provided are genuine'],
  submittersemailaddress_email_1: 'a.okonkwo@example.com',
  contacttelephonenumber_number_1: '+44 7700 900123',
};

describe('buildRecord — adult own-name journey', () => {
  const record = buildRecord(stateWith(ADULT_ANSWERS), SUBMITTED_AT);

  it('classifies the case as an Adult deed poll', () => {
    // AdultTransgender is unreachable: the captured journey never asks. A caseworker sets it.
    expect(record.type).toBe(DeedPollType.Adult);
  });

  it('records that the application arrived online, not at a counter or by post', () => {
    expect(record.postCounter).toBe(PostCounter.Online);
    expect(record.inPerson).toBe(false);
  });

  it('maps the applicant new and old names to their own columns', () => {
    expect(record.newForename).toBe('Alexandra');
    expect(record.newMiddleName).toBe('Jane');
    expect(record.newSurname).toBe('Okonkwo');
    expect(record.oldForename).toBe('Alexander');
    expect(record.oldMiddleName).toBe('John');
    expect(record.oldSurname).toBe('Smith');
  });

  it('stamps application, received and declaration dates with the same instant', () => {
    // An online submission has no postal delay between signing and receipt, and the declaration
    // is made by ticking /ajconsent — so all three are the moment of submission.
    expect(record.dateOfApplication).toEqual(SUBMITTED_AT);
    expect(record.dateReceived).toEqual(SUBMITTED_AT);
    expect(record.dateOfDeclaration).toEqual(SUBMITTED_AT);
  });

  it('takes contact details from the shared tail, not the representative pages', () => {
    expect(record.applicantEmail).toBe('a.okonkwo@example.com');
    expect(record.applicantTelephone).toBe('+44 7700 900123');
  });

  it('folds county onto address line 2 rather than discarding it', () => {
    // The shared schema has no county column. Losing part of the address the deed is posted to
    // would be worse than a denormalised line.
    expect(record.applicantAddress1).toBe('12 Cedar Road');
    expect(record.applicantAddress2).toBe('Flat 4, West Yorkshire');
    expect(record.applicantTownCity).toBe('Leeds');
    expect(record.applicantPostcode).toBe('LS1 4AB');
  });

  it('maps the four-option marital status answer', () => {
    expect(record.maritalStatus).toBe(MaritalStatus.MarriedCivilPartnership);
  });

  it('maps nationality and the chosen Act section', () => {
    expect(record.nationality).toBe(Nationality.BritishCitizen);
    expect(record.nationalitySection).toBe(NationalitySection.Section1);
    expect(record.nationalitySectionOther).toBeNull();
  });

  it('records the citizenship subject as the applicant, and the provenance', () => {
    // MIN-6 / NAT-5. Recorded for every record: "applicant" is as much an answer as "minor".
    expect(record.nationalitySubject).toBe('applicant');
    expect(record.nationalitySectionProvenance).toBe('applicant-asserted');
  });

  it('leaves every minor and parent column null', () => {
    // An adult record carrying parent data would mean the mapping is reading the wrong page.
    expect(record.ageOfMinor).toBeNull();
    expect(record.minorDateOfBirth).toBeNull();
    expect(record.parents).toBeNull();
    expect(record.parentRelationship).toBeNull();
    expect(record.parentAddress1).toBeNull();
    expect(record.parentPostcode).toBeNull();
    expect(record.parentCountry).toBeNull();
    expect(record.secondParentName).toBeNull();
    expect(record.secondParentRelationship).toBeNull();
  });

  it('leaves representative columns null when the applicant applies for themselves', () => {
    expect(record.representativeName).toBeNull();
    expect(record.representativeEmail).toBeNull();
    expect(record.representativeAddress1).toBeNull();
  });

  it('sets no reference or state — those belong to the transaction', () => {
    // Leaving them out means this function cannot write a reference outside the transaction
    // that allocates it.
    expect(record.referencenumber).toBeUndefined();
    expect(record.displayReference).toBeUndefined();
    expect(record.state).toBeUndefined();
    expect(INITIAL_STATE).toBe(DeedPollState.Received);
  });
});

describe('buildRecord — optional and absent values', () => {
  it('nulls a blank middle name rather than storing an empty string', () => {
    const record = buildRecord(
      stateWith({ ...ADULT_ANSWERS, ajnewname_text_2: '   ' }),
      SUBMITTED_AT,
    );
    expect(record.newMiddleName).toBeNull();
  });

  it('omits address line 2 entirely when neither line 2 nor county is given', () => {
    const record = buildRecord(
      stateWith({
        ...ADULT_ANSWERS,
        applicantsaddress_address_1: {
          address_line_one: '1 High Street',
          city: 'York',
          postcode: 'YO1 1AA',
          country: 'England',
        },
      }),
      SUBMITTED_AT,
    );
    expect(record.applicantAddress2).toBeNull();
  });

  it('keeps county alone on line 2 when line 2 is absent', () => {
    const record = buildRecord(
      stateWith({
        ...ADULT_ANSWERS,
        applicantsaddress_address_1: {
          address_line_one: '1 High Street',
          city: 'York',
          county: 'North Yorkshire',
          postcode: 'YO1 1AA',
          country: 'England',
        },
      }),
      SUBMITTED_AT,
    );
    expect(record.applicantAddress2).toBe('North Yorkshire');
  });

  it('maps an unrecognised marital-status answer to undefined, not a wrong enum', () => {
    // Prisma then leaves the column null. Guessing a status would put a false answer on a legal
    // record; absence is recoverable, a wrong value is not.
    const record = buildRecord(
      stateWith({ ...ADULT_ANSWERS, ajcurrentstatus_radios_1: 'Something else' }),
      SUBMITTED_AT,
    );
    expect(record.maritalStatus).toBeUndefined();
  });

  it('stores the escape-hatch free text alongside the NoneOfTheAbove section', () => {
    // Integrity test I-1: `requiredWhen` guarantees the text is present whenever this section is
    // chosen, so the pair can never be a section with no meaning.
    const record = buildRecord(
      stateWith({
        ...ADULT_ANSWERS,
        ajnationalityact_radios_1: 'None of the above apply',
        ajnationalityact_text_1: 'Section 4C',
      }),
      SUBMITTED_AT,
    );
    expect(record.nationalitySection).toBe(NationalitySection.NoneOfTheAbove);
    expect(record.nationalitySectionOther).toBe('Section 4C');
  });
});

describe('buildRecord — legal representative branch', () => {
  const record = buildRecord(
    stateWith({
      ...ADULT_ANSWERS,
      ajyourself_radios_1: "No, I am a legal representative changing a client's name",
      legalrepresentative_text_1: 'Priya Raman',
      legalrepresentative_email_1: 'priya@lawfirm.example.com',
      legalrepresentative_address_1: {
        address_line_one: '30 Chancery Lane',
        city: 'London',
        postcode: 'WC2A 1LR',
        country: 'England',
      },
    }),
    SUBMITTED_AT,
  );

  it('stores the representative separately from the applicant', () => {
    expect(record.representativeName).toBe('Priya Raman');
    expect(record.representativeEmail).toBe('priya@lawfirm.example.com');
    expect(record.representativeAddress1).toBe('30 Chancery Lane');
    expect(record.representativePostcode).toBe('WC2A 1LR');
  });

  it('keeps the applicant name and address as the applicant, not the representative', () => {
    // D10: the two emails on this branch are different people. Conflating them would send
    // correspondence about a name change to the wrong person.
    expect(record.newSurname).toBe('Okonkwo');
    expect(record.applicantAddress1).toBe('12 Cedar Road');
    expect(record.applicantEmail).toBe('a.okonkwo@example.com');
  });
});
