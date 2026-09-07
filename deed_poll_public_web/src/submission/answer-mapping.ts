/**
 * Maps the journey's spec-named answers onto the shared `DeedPoll` columns.
 *
 * This is the ONLY place the two vocabularies meet. Everywhere else the app speaks spec field
 * names (`ajnewname_text_1`) and the database speaks Dynamics-derived column names
 * (`newForename`) — see journey-session.ts for why the session keeps the spec's names.
 *
 * Option values are the applicant-facing STRINGS from the page definitions, because that is
 * what the session holds. Mapping them to Prisma enums here means a change to an option's
 * wording breaks a test in this file rather than silently writing a null to the database.
 */
import {
  DeedPollType,
  MaritalStatus,
  Nationality,
  NationalitySection,
} from '@prisma/client';

/**
 * `/ajcurrentstatus` option → `MaritalStatus`.
 *
 * The spec's option text is long-form ("Single, never married and never registered in a civil
 * partnership") where the enum member is not, so this cannot be derived by normalising strings.
 */
export const MARITAL_STATUS_BY_ANSWER: Record<string, MaritalStatus> = {
  'Single, never married and never registered in a civil partnership':
    MaritalStatus.Single,
  'Married/civil partnership': MaritalStatus.MarriedCivilPartnership,
  Widowed: MaritalStatus.Widowed,
  'Divorced/civil partnership dissolved': MaritalStatus.DivorcedDissolved,
};

/** `/ajnationality` option → `Nationality`. */
export const NATIONALITY_BY_ANSWER: Record<string, Nationality> = {
  'British citizen': Nationality.BritishCitizen,
  'British dependent territories citizen':
    Nationality.BritishDependantTerritoriesCitizen,
  'Commonwealth citizen': Nationality.CommonwealthCitizen,
};

/**
 * `/ajnationalityact` option → `NationalitySection`.
 *
 * "None of the above apply" maps to `NoneOfTheAbove`, and the applicant's free text goes to
 * `nationalitySectionOther`. That pairing is what makes integrity test I-1 meaningful: the
 * section is never null when the escape hatch is used, and the text is required alongside it
 * (`requiredWhen` on the field), so no record reaches the database with no section at all.
 */
export const NATIONALITY_SECTION_BY_ANSWER: Record<string, NationalitySection> = {
  'Section 1 (1)': NationalitySection.Section1,
  'Section 11 (1)': NationalitySection.Section11,
  'Section 37 (1)': NationalitySection.Section37,
  'Section 6 (1)': NationalitySection.Section6,
  'None of the above apply': NationalitySection.NoneOfTheAbove,
};

/**
 * Is this a minor application, judged by the route the applicant actually took?
 *
 * NOT the same question as `journeytype_radios_1 === 'Minor'`, and the difference is spec edge
 * E8. Answering "Yes" on `/minorsmaritalstatus` — the minor is or has been married — is an
 * ELIGIBILITY EXIT: `next()` sends them to `/ajyourself` and they complete the adult journey.
 * E8 changes the page route only; the first answer stays `Minor` forever, because answers are
 * never deleted when a branch is abandoned (see check-answers.ts).
 *
 * So a married minor reached submission having filled in the adult pages, and was recorded from
 * the minor ones: `type: Minor`, names read from `minors*` (null — never answered on that
 * route), no applicant address, `ageOfMinor` from an abandoned page, and `maritalStatus: Single`
 * for someone who had just declared they were married. A comment here asserted the case was
 * unreachable rather than checking it. Found in adversarial review of Phase 3 (NEW-6).
 *
 * Deciding it in ONE function, used for the type, the name source, the marital status and the
 * citizenship subject, is what stops those four answers disagreeing about which journey ran.
 */
export function isMinorApplication(answers: {
  journeytype_radios_1?: unknown;
  minorsmaritalstatus_radios_1?: unknown;
}): boolean {
  if (answers.journeytype_radios_1 !== 'Minor') return false;
  return answers.minorsmaritalstatus_radios_1 !== 'Yes';
}

/**
 * Case type from the journey's routing answers.
 *
 * Takes the resolved `isMinor` rather than the raw first answer, so E8's adult exit cannot be
 * classified as a minor case — see isMinorApplication().
 *
 * The captured service never asks whether the application is transgender-related, so
 * `AdultTransgender` and `MinorTransgender` are unreachable from this journey — a caseworker
 * sets them if the evidence shows it. `Unknown` is not used: the journey always knows whether
 * it is an adult or a minor application, because that is its first question.
 */
export function deedPollTypeFor(isMinor: boolean): DeedPollType {
  return isMinor ? DeedPollType.Minor : DeedPollType.Adult;
}

/**
 * Which person's citizenship the nationality answers describe (MIN-6).
 *
 * A minor application's nationality pages are answered about the MINOR, confirmed by the
 * service team — while every hint on those screens says "Applicant" (spec defect D6). The
 * stored value was therefore ambiguous: a caseworker could not tell which person had been
 * assessed. Recording the subject explicitly resolves that without waiting for the Phase 5
 * copy fix, and is why `nationalitySubject` was added to the schema (D2).
 */
export function nationalitySubjectFor(isMinor: boolean): string {
  return isMinor ? 'minor' : 'applicant';
}

/**
 * How the Act section was arrived at (NAT-5).
 *
 * Phase 3 writes `applicant-asserted` for every record, and that is not a placeholder: the
 * captured journey genuinely asks the applicant to pick a section unaided, which is the defect
 * NAT-1 describes. When Phase 5 derives the section instead, this becomes `derived` or
 * `derived-confirmed`, and provenance is what identifies which cases were assessed under which
 * regime if the derivation rule is later found wrong.
 *
 * The vocabulary is fixed: derived | derived-confirmed | applicant-asserted |
 * caseworker-determined | awaiting-caseworker.
 */
export const PROVENANCE_APPLICANT_ASSERTED = 'applicant-asserted';

/**
 * Address parts → the four flat address columns of one prefix group.
 *
 * The shared schema has no county column, so `county` is folded onto address line 2 rather
 * than dropped — losing part of a postal address to which the deed is sent would be worse than
 * a slightly denormalised line. `country` maps only for the parent group, the one place the
 * schema has a country column.
 */
export interface FlatAddress {
  address1: string | null;
  address2: string | null;
  townCity: string | null;
  postcode: string | null;
  country: string | null;
}

/** What separates line 2 from county in the folded column. */
export const ADDRESS_FOLD_SEPARATOR = ', ';

/**
 * Longest folded line 2 the narrowest column it reaches will accept.
 *
 * `parentAddress2` is `VarChar(100)` (schema.prisma:207). `applicantAddress2` is unbounded `text`,
 * so this is stricter than that group needs — deliberately, matching the reasoning already recorded
 * for `FIELD_BOUNDS.text`: one number that every group satisfies cannot drift apart from the
 * columns, whereas a per-group limit would need remembering when a new address group is added.
 */
export const ADDRESS_FOLD_LIMIT = 100;

/**
 * The longest each of line 2 and county may be TOGETHER, as the applicant experiences it.
 *
 * Derived rather than written down so it cannot disagree with the limit or the separator.
 */
export const ADDRESS_FOLD_CONTENT_LIMIT =
  ADDRESS_FOLD_LIMIT - ADDRESS_FOLD_SEPARATOR.length;

/**
 * Line 2 and county as one column value.
 *
 * Exported so the VALIDATOR bounds the same string the mapper writes. Two individually-valid
 * 100-character parts folded to 202 characters into `parentAddress2 VarChar(100)` and failed at
 * submission with an unrecoverable 500 — the applicant retried three times, the failure page named
 * no field, and the county box was still prefilled. Found in the Phase 3 re-review (RERUN-3).
 *
 * The NEW-3 machinery could not catch it: `FIELD_BOUNDS` bounds a FIELD, and this constraint is on
 * a CONCATENATION of two fields, each of which is individually within its bound. That is why the
 * fold has its own limit and its own validation, rather than the per-part limits being shrunk —
 * halving them would reject a long, real line 2 that fits the column perfectly well on its own.
 */
export function foldAddressLineTwo(
  lineTwo: string | null,
  county: string | null,
): string | null {
  return [lineTwo, county].filter(Boolean).join(ADDRESS_FOLD_SEPARATOR) || null;
}

export function flattenAddress(
  parts: Record<string, string> | undefined,
): FlatAddress {
  const get = (key: string): string | null => {
    const value = parts?.[key]?.trim();
    return value ? value : null;
  };
  return {
    address1: get('address_line_one'),
    // County has no column of its own. Appended rather than discarded — and bounded, because the
    // column this lands in is narrower than the two parts it joins (RERUN-3).
    address2: foldAddressLineTwo(get('address_line_two'), get('county')),
    townCity: get('city'),
    postcode: get('postcode'),
    country: get('country'),
  };
}

/**
 * Join a name's parts into the `parents` / `secondParentName` single-column shape.
 *
 * Those columns hold a name as one string, where the journey collects forenames, middle names
 * and surname separately. Blank middle names are dropped rather than leaving a double space.
 */
export function joinName(
  ...parts: (string | null | undefined)[]
): string | null {
  const joined = parts
    .map((p) => p?.trim())
    .filter((p): p is string => Boolean(p))
    .join(' ');
  return joined || null;
}
