/**
 * Minor journey: the person with parental responsibility, and the conditional second parent.
 *
 * Spec: journey-map.md §5.1. Note the non-sequential field ids (text_5, text_6, text_4,
 * text_2) — preserved verbatim from the capture, where they reflect the MoJ Forms editor's
 * edit history rather than render order.
 */
import { PageDefinition } from '../page-definition';

export const PARENTSDETAILS_PAGE: PageDefinition = {
  slug: '/parentsdetails',
  title: 'Name of person with parental responsibility',
  pageType: 'multiplequestions',
  backLink: '/journeytype',
  fields: [
    {
      name: 'parentsdetails_text_5',
      type: 'text',
      label: 'Forenames',
      required: true,
      errorMessage: 'Enter your forenames',
      autocomplete: 'given-name',
    },
    {
      name: 'parentsdetails_text_6',
      type: 'text',
      label: 'Middle names (optional)',
      hint:
        'You must state any middle name or names you have or leave blank if you do not have a middle name',
      required: false,
    },
    {
      name: 'parentsdetails_text_4',
      type: 'text',
      label: 'Surname',
      required: true,
      errorMessage: 'Enter your surname',
      autocomplete: 'family-name',
    },
    {
      name: 'parentsdetails_text_2',
      type: 'text',
      label: 'What is your relationship to the minor?',
      hint:
        "Specify if you are the minor's mother, father, guardian, or state your legal responsibility",
      required: true,
      errorMessage: 'Enter your relationship to the minor',
    },
    {
      name: 'parentsdetails_address_1',
      type: 'address',
      legend: 'Address',
      required: true,
      errorMessage: 'Enter your address',
    },
    {
      name: 'parentsdetails_marital_status',
      type: 'radios',
      legend: 'What is your marital status? (optional)',
      hint: 'Your marital status affects which supporting documents are required',
      required: false,
      options: [
        { value: 'Single', text: 'Single' },
        { value: 'Married', text: 'Married' },
        { value: 'Civil partnership', text: 'Civil partnership' },
        { value: 'Divorced', text: 'Divorced' },
        { value: 'Widowed', text: 'Widowed' },
      ],
    },
    {
      name: 'parentsdetails_radios_1',
      type: 'radios',
      legend: 'Is there more than one person with parental responsibility?',
      required: true,
      errorMessage:
        'Select whether there is more than one person with parental responsibility',
      options: [
        { value: 'Yes', text: 'Yes' },
        { value: 'No', text: 'No' },
      ],
    },
  ],
  // Spec edges E6/E7: Yes inserts the additional-parent page.
  next: (answers) =>
    answers['parentsdetails_radios_1'] === 'Yes'
      ? '/additionalparentdetails'
      : '/minorsnewname',
};

export const ADDITIONALPARENTDETAILS_PAGE: PageDefinition = {
  slug: '/additionalparentdetails',
  title: 'Additional parent or guardian',
  pageType: 'multiplequestions',
  backLink: '/parentsdetails',
  fields: [
    {
      name: 'additionalparentdetails_text_1',
      type: 'text',
      // Spec defect D4: the capture has a double space after "Additional". Single-spaced
      // here deliberately.
      label: "Additional parent or guardian's forenames",
      required: true,
      errorMessage: "Enter the additional parent or guardian's forenames",
    },
    {
      name: 'additionalparentdetails_text_2',
      type: 'text',
      label: "Additional parent or guardian's middle names (optional)",
      hint:
        'You must state any middle name or names they have or leave blank if they do not have a middle name',
      required: false,
    },
    {
      name: 'additionalparentdetails_text_3',
      type: 'text',
      label: "Additional parent or guardian's surname",
      required: true,
      errorMessage: "Enter the additional parent or guardian's surname",
    },
    {
      name: 'additionalparentdetails_text_4',
      type: 'text',
      label: 'What is their relationship to the minor?',
      hint: "Are they the minor's mother, father or guardian",
      required: true,
      errorMessage: 'Enter their relationship to the minor',
    },
    {
      name: 'additionalparentdetails_consent',
      type: 'radios',
      legend: 'Has this person consented to the name change? (optional)',
      hint:
        'If they have not consented, you will need to provide a court order with your supporting documents',
      required: false,
      options: [
        { value: 'Yes', text: 'Yes' },
        { value: 'No', text: 'No' },
      ],
    },
  ],
  next: () => '/minorsnewname',
};
