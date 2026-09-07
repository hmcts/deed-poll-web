/**
 * Builds the `DeedPoll` create input from a completed journey.
 *
 * Pure: no Prisma client, no clock, no transaction. `submittedAt` is passed in so a test can
 * assert exact dates and so the same instant is used for every date column on one record.
 *
 * Separated from SubmissionService because this is where the 43 spec fields land on ~40 columns
 * and it is the part most likely to be wrong. Keeping it free of I/O means every branch is
 * unit-testable without a database.
 */
import { DeedPollState, Prisma, PostCounter } from '@prisma/client';

import { getAnswer, getParts, JourneyState } from '../journey/journey-session';
import {
  deedPollTypeFor,
  flattenAddress,
  isMinorApplication,
  joinName,
  MARITAL_STATUS_BY_ANSWER,
  NATIONALITY_BY_ANSWER,
  NATIONALITY_SECTION_BY_ANSWER,
  nationalitySubjectFor,
  PROVENANCE_APPLICANT_ASSERTED,
} from './answer-mapping';

/** Blank string → null, so an untouched optional field is absent rather than empty. */
function orNull(value: string): string | null {
  return value.trim() ? value.trim() : null;
}

/**
 * A whole-number answer → `number`, or null when it is not one.
 *
 * `page-validator.ts` rejects a non-numeric age, so this is unreachable through the journey today.
 * It exists because `Number("2 5")` is `NaN` and Prisma writes `NaN` to an `Int?` column as NULL
 * **silently** rather than erroring — so the one thing that would have made RERUN-2 visible was
 * the one thing that did not happen. A session created before that fix can still hold `"2 5"`.
 *
 * Guarding the mapper's own output rather than trusting an upstream check is the shape `toDate()`
 * already uses below, and the RERUN-3 lesson: the writer owns what reaches the column.
 */
function wholeNumberOrNull(value: string | null): number | null {
  if (value === null) return null;
  const n = Number(value);
  return Number.isInteger(n) ? n : null;
}

/**
 * A `date` composite → `Date`, or null when incomplete.
 *
 * UTC midday, not midnight: a date-only value stored at 00:00 UTC renders as the PREVIOUS day
 * anywhere behind UTC, and this is a date of birth on a legal document. Midday is safe in every
 * timezone the service is used from. `page-validator.ts` has already rejected impossible
 * calendar dates, so this only has to handle absence.
 */
function toDate(parts: Record<string, string>): Date | null {
  const { day, month, year } = parts;
  if (!day || !month || !year) return null;
  const d = new Date(
    Date.UTC(Number(year), Number(month) - 1, Number(day), 12, 0, 0),
  );
  return Number.isNaN(d.getTime()) ? null : d;
}

/**
 * Which name fields hold the applicant's name.
 *
 * An adult application collects the applicant's own names; a minor application collects the
 * MINOR's names on differently-named pages. Both land on the same `newForename`/`oldSurname`
 * columns, because the deed is about one person's name change either way — the caseworker
 * distinguishes them by `type`, and now also by `nationalitySubject`.
 */
function nameFields(state: JourneyState, isMinor: boolean) {
  const prefix = isMinor ? 'minors' : 'aj';
  return {
    newForename: orNull(getAnswer(state, `${prefix}newname_text_1`)),
    newMiddleName: orNull(getAnswer(state, `${prefix}newname_text_2`)),
    newSurname: orNull(getAnswer(state, `${prefix}newname_text_3`)),
    oldForename: orNull(getAnswer(state, `${prefix}oldname_text_1`)),
    oldMiddleName: orNull(getAnswer(state, `${prefix}oldname_text_2`)),
    oldSurname: orNull(getAnswer(state, `${prefix}oldname_text_3`)),
  };
}

/**
 * Build the create input for a completed journey.
 *
 * `referencenumber`, `displayReference` and `state` are NOT set here — the reference is
 * allocated inside the transaction, and the state is fixed at `Received` by the caller. Leaving
 * them out means this function cannot accidentally write a reference outside the transaction
 * that allocates it.
 */
export function buildRecord(
  state: JourneyState,
  submittedAt: Date,
): Prisma.DeedPollCreateInput {
  // The route taken, not merely the first answer — a married minor exits to the adult journey
  // (spec edge E8) while `journeytype_radios_1` stays `Minor`. See isMinorApplication().
  const isMinor = isMinorApplication(state.answers);

  // Whose address is the applicant's. A minor application collects the PARENT's address on
  // /parentsdetails; the minor has no separate address in the captured service.
  const applicantAddress = flattenAddress(
    getParts(state, 'applicantsaddress_address_1'),
  );
  const parentAddress = flattenAddress(getParts(state, 'parentsdetails_address_1'));
  const representativeAddress = flattenAddress(
    getParts(state, 'legalrepresentative_address_1'),
  );

  const minorAge = orNull(getAnswer(state, 'minorsdateofbirthandstatus_number_1'));

  return {
    ...nameFields(state, isMinor),
    type: deedPollTypeFor(isMinor),

    // Every record from this journey arrived online, which is what distinguishes it from a
    // counter or postal application in the caseworker's queue.
    postCounter: PostCounter.Online,
    inPerson: false,

    // Dates. dateOfApplication and dateReceived are the same instant for an online submission:
    // there is no postal delay between the applicant signing and the service receiving it.
    dateOfApplication: submittedAt,
    dateReceived: submittedAt,
    // The declaration is made by ticking /ajconsent, so the declaration date is submission.
    dateOfDeclaration: submittedAt,

    // --- Applicant contact. Collected once, in the shared tail, for every journey. ---
    applicantEmail: orNull(getAnswer(state, 'submittersemailaddress_email_1')),
    applicantTelephone: orNull(getAnswer(state, 'contacttelephonenumber_number_1')),

    // --- Applicant address (adult journeys only; a minor's is the parent's). ---
    applicantAddress1: applicantAddress.address1,
    applicantAddress2: applicantAddress.address2,
    applicantTownCity: applicantAddress.townCity,
    applicantPostcode: applicantAddress.postcode,

    // --- Legal representative / on-behalf submitter. ---
    representativeName: orNull(getAnswer(state, 'legalrepresentative_text_1')),
    representativeEmail: orNull(getAnswer(state, 'legalrepresentative_email_1')),
    representativeAddress1: representativeAddress.address1,
    representativeAddress2: representativeAddress.address2,
    representativeTownCity: representativeAddress.townCity,
    representativePostcode: representativeAddress.postcode,

    // --- Marital status. The minor journey asks a Yes/No ELIGIBILITY question, not a status:
    // an unmarried minor is Single, which is also power_app_nest's create-time default. A "Yes"
    // is not a minor case at all — E8 routes them into the adult journey, `isMinor` is false,
    // and the four-option adult answer they gave there is what gets mapped.
    maritalStatus: isMinor
      ? MARITAL_STATUS_BY_ANSWER[
          'Single, never married and never registered in a civil partnership'
        ]
      : MARITAL_STATUS_BY_ANSWER[getAnswer(state, 'ajcurrentstatus_radios_1')],

    // --- Minor details. Read only on the minor route: E8's adult exit leaves answers behind on
    // the minor pages it passed through, and an adult case carrying an `ageOfMinor` would tell a
    // caseworker there is a child involved when there is not.
    ageOfMinor: isMinor ? wholeNumberOrNull(minorAge) : null,
    minorDateOfBirth: isMinor
      ? toDate(getParts(state, 'minorsdateofbirthandstatus_date_1'))
      : null,

    // The person with parental responsibility. `parents` holds a name only, which is why
    // parentRelationship and the parent address columns were added (D2).
    parents: joinName(
      getAnswer(state, 'parentsdetails_text_5'),
      getAnswer(state, 'parentsdetails_text_6'),
      getAnswer(state, 'parentsdetails_text_4'),
    ),
    parentRelationship: orNull(getAnswer(state, 'parentsdetails_text_2')),
    parentAddress1: parentAddress.address1,
    parentAddress2: parentAddress.address2,
    parentTownCity: parentAddress.townCity,
    parentPostcode: parentAddress.postcode,
    parentCountry: parentAddress.country,

    // The conditional second parent. Collected on /additionalparentdetails and, before D2, the
    // whole page's answers were discarded.
    secondParentName: joinName(
      getAnswer(state, 'additionalparentdetails_text_1'),
      getAnswer(state, 'additionalparentdetails_text_2'),
      getAnswer(state, 'additionalparentdetails_text_3'),
    ),
    secondParentRelationship: orNull(
      getAnswer(state, 'additionalparentdetails_text_4'),
    ),

    // --- Nationality. ---
    nationality: NATIONALITY_BY_ANSWER[getAnswer(state, 'ajnationality_radios_1')],
    nationalitySection:
      NATIONALITY_SECTION_BY_ANSWER[getAnswer(state, 'ajnationalityact_radios_1')],
    // Free text accompanying "None of the above apply". `requiredWhen` on the field guarantees
    // it is present whenever the section is NoneOfTheAbove (integrity test I-1).
    nationalitySectionOther: orNull(getAnswer(state, 'ajnationalityact_text_1')),
    // MIN-6 / NAT-5. Recorded for every record, not just minors: knowing the subject is
    // "applicant" is as much an answer as knowing it is "minor".
    nationalitySubject: nationalitySubjectFor(isMinor),
    // Phase 5: provenance is 'derived' when the derived flow was used (detected by presence of
    // naturalisation answer), otherwise 'applicant-asserted' (old Act picker flow).
    nationalitySectionProvenance: getAnswer(state, 'naturalisation_radios_1')
      ? 'derived'
      : PROVENANCE_APPLICANT_ASSERTED,
  };
}

/** The state every public submission starts in. Exported so the test names it, not a literal. */
export const INITIAL_STATE = DeedPollState.Received;
