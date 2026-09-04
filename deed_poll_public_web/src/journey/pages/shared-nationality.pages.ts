/**
 * Nationality pages, reached by every journey.
 *
 * Spec: journey-map.md §6. These are the highest-comprehension-risk screens in the service
 * and the subject of both redesign documents. Phase 1 builds them AS SPECIFIED so PARITY can
 * reach 138/138; the redesign (derive rather than ask) is Phase 5, gated on legal review.
 *
 * Phase 4 fixes:
 *   D3  Act sections reordered numerically (1, 6, 11, 37) — FIXED
 *   D5  "None of these" escape route added — FIXED
 *   D6  minor path now has its own page naming the minor — FIXED
 */
import { PageDefinition } from '../page-definition';

export const AJNATIONALITY_PAGE: PageDefinition = {
  slug: '/ajnationality',
  title: "Applicant's nationality",
  pageType: 'singlequestion',
  backLink: '/ajcurrentstatus',
  fields: [
    {
      name: 'ajnationality_radios_1',
      type: 'radios',
      legend: "Applicant's nationality",
      legendIsPageHeading: true,
      required: true,
      errorMessage: "Select the applicant's nationality",
      options: [
        { value: 'British citizen', text: 'British citizen' },
        {
          value: 'British dependent territories citizen',
          text: 'British dependent territories citizen',
        },
        { value: 'Commonwealth citizen', text: 'Commonwealth citizen' },
        {
          value: 'None of these',
          text: 'None of these',
          hint: 'Your nationality is not listed above',
        },
      ],
    },
  ],
  next: () => '/naturalisation',
};

export const MINORSNATIONALITY_PAGE: PageDefinition = {
  slug: '/minorsnationality',
  title: "Minor's nationality",
  pageType: 'singlequestion',
  backLink: '/minorsconsentletter',
  fields: [
    {
      name: 'ajnationality_radios_1',
      type: 'radios',
      legend: "Minor's nationality",
      legendIsPageHeading: true,
      required: true,
      errorMessage: "Select the minor's nationality",
      options: [
        { value: 'British citizen', text: 'British citizen' },
        {
          value: 'British dependent territories citizen',
          text: 'British dependent territories citizen',
        },
        { value: 'Commonwealth citizen', text: 'Commonwealth citizen' },
        {
          value: 'None of these',
          text: 'None of these',
          hint: "The minor's nationality is not listed above",
        },
      ],
    },
  ],
  next: () => '/minorsnaturalisation',
};

export const MINORSNATIONALITYACT_PAGE: PageDefinition = {
  slug: '/minorsnationalityact',
  title: "Minor's nationality",
  pageType: 'multiplequestions',
  backLink: '/minorsnationality',
  fields: [
    {
      name: 'ajnationalityact_radios_1',
      type: 'radios',
      legend: 'Please choose a section',
      required: true,
      errorMessage:
        'Select which section of the British Nationality Act 1981 applies',
      options: [
        {
          value: 'Section 1 (1)',
          text: 'Section 1 (1)',
          hint:
            'The minor was born in the UK, or in a British dependent territory or a Commonwealth country, and at the time of their birth, their mother or father was either: a British citizen; or settled in the United Kingdom or the country where they were born.',
        },
        {
          value: 'Section 6 (1)',
          text: 'Section 6 (1)',
          hint:
            'The minor has a naturalisation certificate. When prompted to upload supporting documents a copy of the naturalisation certificate must be included.',
        },
        {
          value: 'Section 37 (1)',
          text: 'Section 37 (1)',
          hint:
            'The minor is a citizen of a British dependent territory or a Commonwealth Country.',
        },
        {
          value: 'None of the above apply',
          text: 'None of the above apply',
          hint:
            'Enter below which section of the British Nationality Act 1981 applies.',
        },
      ],
    },
    {
      name: 'ajnationalityact_text_1',
      type: 'text',
      label: 'If none of the above apply (optional)',
      hint: 'Input the relevant section below',
      required: false,
      requiredWhen: {
        field: 'ajnationalityact_radios_1',
        hasValue: ['None of the above apply'],
      },
      errorMessage:
        'Enter which section of the British Nationality Act 1981 applies',
    },
  ],
  next: () => '/onbehalfofminordeclaration',
};

export const AJNATIONALITYACT_PAGE: PageDefinition = {
  slug: '/ajnationalityact',
  // Same <h1> as the previous page in the capture — a duplicate-heading defect resolved by
  // the Phase 5 redesign, kept here for parity.
  title: "Applicant's nationality",
  pageType: 'multiplequestions',
  backLink: '/ajnationality',
  fields: [
    {
      name: 'ajnationalityact_radios_1',
      type: 'radios',
      legend: 'Please choose a section',
      required: true,
      errorMessage:
        'Select which section of the British Nationality Act 1981 applies',
      options: [
        {
          value: 'Section 1 (1)',
          text: 'Section 1 (1)',
          hint:
            'Applicant was born in the UK on or after 1 January 1983, or in a British dependent territory or a Commonwealth country on or after 21 May 2002, and at the time of their birth, their mother or father was either: a British citizen; or settled in the United Kingdom or the country where they were born.',
        },
        {
          value: 'Section 6 (1)',
          text: 'Section 6 (1)',
          hint:
            'Applicant has a naturalisation certificate. When prompted to upload supporting documents a copy of the naturalisation certificate must be included.',
        },
        {
          value: 'Section 11 (1)',
          text: 'Section 11 (1)',
          hint:
            'Applicant was born on or before 31 December 1982 in the UK, a British Dependent Territory or a Commonwealth Country, and is either: a British Citizen; or a citizen with the right to remain in the UK under the Immigration Act 1971 (as then in force).',
        },
        {
          value: 'Section 37 (1)',
          text: 'Section 37 (1)',
          hint:
            'Applicant is a citizen of a British dependent territory or a Commonwealth Country.',
        },
        {
          value: 'None of the above apply',
          text: 'None of the above apply',
          hint:
            'Enter below which section of the British Nationality Act 1981 applies.',
        },
      ],
    },
    {
      name: 'ajnationalityact_text_1',
      type: 'text',
      label: 'If none of the above apply (optional)',
      hint: 'Input the relevant section below',
      // Optional in the capture — which lets an applicant select "None of the above apply",
      // type nothing, and submit a record with NO citizenship section at all. Integrity test
      // I-1 asserts that cannot happen, so the field is conditionally required instead:
      // optional unless the escape hatch is chosen.
      required: false,
      requiredWhen: {
        field: 'ajnationalityact_radios_1',
        hasValue: ['None of the above apply'],
      },
      errorMessage:
        'Enter which section of the British Nationality Act 1981 applies',
    },
  ],
  // Minor journey inserts its own declaration before the documents page; adult goes straight
  // to the adult supporting-documents content page.
  next: (answers) =>
    answers['journeytype_radios_1'] === 'Minor'
      ? '/onbehalfofminordeclaration'
      : '/ajuploadsupportinginfo',
};
