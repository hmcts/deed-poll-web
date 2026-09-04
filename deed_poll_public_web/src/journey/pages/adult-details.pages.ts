/**
 * The adult journey's applicant-detail pages, shared by all three sub-branches.
 *
 * Spec: journey-map.md §4.4. New name is collected BEFORE old name in the captured service
 * — preserved, since the check-answers ordering and the harness both follow the spec.
 */
import { PageDefinition } from '../page-definition';

export const AJNEWNAME_PAGE: PageDefinition = {
  slug: '/ajnewname',
  title: "Applicant's new name in full",
  pageType: 'multiplequestions',
  backLink: '/ajyourself',
  fields: [
    {
      name: 'ajnewname_text_1',
      type: 'text',
      label: "Applicant's new forenames",
      hint: 'Titles such as Mr, Mrs, Lady or Sir will not be accepted',
      required: true,
      errorMessage: "Enter the applicant's new forenames",
    },
    {
      name: 'ajnewname_text_2',
      type: 'text',
      label: "Applicant's new middle names (optional)",
      hint:
        'If applicable, state any middle name or names in full or leave blank if a middle name is not wanted',
      required: false,
    },
    {
      name: 'ajnewname_text_3',
      type: 'text',
      label: "Applicant's new surname",
      required: true,
      errorMessage: "Enter the applicant's new surname",
    },
  ],
  next: () => '/ajoldname',
};

export const AJOLDNAME_PAGE: PageDefinition = {
  slug: '/ajoldname',
  title: "Applicant's old name in full",
  pageType: 'multiplequestions',
  backLink: '/ajnewname',
  fields: [
    {
      name: 'ajoldname_text_1',
      type: 'text',
      label: "Applicant's old forenames",
      required: true,
      errorMessage: "Enter the applicant's old forenames",
    },
    {
      name: 'ajoldname_text_2',
      type: 'text',
      label: "Applicant's old middle names (optional)",
      hint:
        "You must state any middle names shown on the applicant's birth certificate or leave blank if the applicant does not have a middle name.",
      required: false,
    },
    {
      name: 'ajoldname_text_3',
      type: 'text',
      label: "Applicant's old surname",
      required: true,
      errorMessage: "Enter the applicant's old surname",
    },
  ],
  next: () => '/applicantsaddress',
};

export const APPLICANTS_ADDRESS_PAGE: PageDefinition = {
  slug: '/applicantsaddress',
  title: "Applicant's address",
  pageType: 'singlequestion',
  backLink: '/ajoldname',
  fields: [
    {
      name: 'applicantsaddress_address_1',
      type: 'address',
      legend: "Applicant's address",
      legendIsPageHeading: true,
      hint:
        "This must be the applicant's permanent address. This address will be used to send your documents to.",
      required: true,
      errorMessage: "Enter the applicant's address",
    },
  ],
  next: () => '/ajcurrentstatus',
};

export const AJCURRENTSTATUS_PAGE: PageDefinition = {
  slug: '/ajcurrentstatus',
  title: "Applicant's legal marital status",
  pageType: 'singlequestion',
  backLink: '/applicantsaddress',
  fields: [
    {
      name: 'ajcurrentstatus_radios_1',
      type: 'radios',
      legend: "Applicant's legal marital status",
      legendIsPageHeading: true,
      hint: "Select the applicant's current legal marital status",
      required: true,
      errorMessage: "Select the applicant's legal marital status",
      options: [
        {
          value: 'Single, never married and never registered in a civil partnership',
          text: 'Single, never married and never registered in a civil partnership',
        },
        { value: 'Married/civil partnership', text: 'Married/civil partnership' },
        { value: 'Widowed', text: 'Widowed' },
        {
          value: 'Divorced/civil partnership dissolved',
          text: 'Divorced/civil partnership dissolved',
        },
      ],
    },
  ],
  next: () => '/ajnationality',
};
