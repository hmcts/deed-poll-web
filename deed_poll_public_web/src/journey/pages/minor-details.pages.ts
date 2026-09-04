/**
 * Minor journey: the minor's names, marital status, age and conditional consent letter.
 *
 * Spec: journey-map.md §5.1.
 */
import { PageDefinition } from '../page-definition';

export const MINORSNEWNAME_PAGE: PageDefinition = {
  slug: '/minorsnewname',
  title: "Minor's new name in full",
  pageType: 'multiplequestions',
  backLink: '/parentsdetails',
  fields: [
    {
      name: 'minorsnewname_text_1',
      type: 'text',
      label: "Minor's new forenames",
      hint: 'Titles such as Mr, Mrs, Lady or Sir will not be accepted',
      required: true,
      errorMessage: "Enter the minor's new forenames",
    },
    {
      name: 'minorsnewname_text_2',
      type: 'text',
      label: "Minor's new middle names (optional)",
      hint:
        'If applicable, state any middle name or names in full or leave blank if the minor does not want a middle name.',
      required: false,
    },
    {
      name: 'minorsnewname_text_3',
      type: 'text',
      label: "Minor's new surname",
      required: true,
      errorMessage: "Enter the minor's new surname",
    },
  ],
  next: () => '/minorsoldname',
};

export const MINORSOLDNAME_PAGE: PageDefinition = {
  slug: '/minorsoldname',
  title: "Minor's old name in full",
  pageType: 'multiplequestions',
  backLink: '/minorsnewname',
  fields: [
    {
      name: 'minorsoldname_text_1',
      type: 'text',
      label: "Minor's old forenames",
      required: true,
      errorMessage: "Enter the minor's old forenames",
    },
    {
      name: 'minorsoldname_text_2',
      type: 'text',
      label: "Minor's old middle names (optional)",
      hint:
        "You must state any middle names shown on the minor's birth certificate or leave blank if the minor does not have a middle name.",
      required: false,
    },
    {
      name: 'minorsoldname_text_3',
      type: 'text',
      label: "Minor's old surname",
      required: true,
      errorMessage: "Enter the minor's old surname",
    },
  ],
  next: () => '/minorsmaritalstatus',
};

export const MINORSMARITALSTATUS_PAGE: PageDefinition = {
  slug: '/minorsmaritalstatus',
  title: "Minor's marital status",
  pageType: 'singlequestion',
  backLink: '/minorsoldname',
  fields: [
    {
      name: 'minorsmaritalstatus_radios_1',
      type: 'radios',
      legend: "Minor's marital status",
      legendIsPageHeading: true,
      hint:
        'Is the minor currently married or in a civil partnership, or have they ever been married or in a civil partnership?',
      required: true,
      errorMessage: "Select the minor's marital status",
      options: [
        {
          value: 'Yes',
          text: 'Yes',
          hint: 'You will be directed to complete an adult application',
        },
        { value: 'No', text: 'No' },
      ],
    },
  ],
  // Spec edge E8: a married minor is an ELIGIBILITY exit, not a data answer — they must use
  // the adult journey. Inferred from the option hint (journey-map.md §5), the one edge the
  // spec could not confirm from back-links.
  next: (answers) =>
    answers['minorsmaritalstatus_radios_1'] === 'Yes'
      ? '/ajyourself'
      : '/minorsdateofbirthandstatus',
};

export const MINORSDOB_PAGE: PageDefinition = {
  slug: '/minorsdateofbirthandstatus',
  // Spec defect D2: the capture's <title> says "Minor's  age" while its <h1> says "Minor's
  // date of birth". One title, used for both.
  title: "Minor's date of birth",
  pageType: 'multiplequestions',
  backLink: '/minorsmaritalstatus',
  fields: [
    {
      name: 'minorsdateofbirthandstatus_number_1',
      type: 'number',
      label: "Minor's age",
      hint: "Enter the minor's current age in years",
      required: true,
      // The service's only enforced eligibility rule.
      max: 17,
      widthClass: '2',
      errorMessage: "Enter the minor's age in years",
    },
    {
      name: 'minorsdateofbirthandstatus_date_1',
      type: 'date',
      legend: "Minor's date of birth",
      hint: 'For example, 27 3 2010',
      required: true,
      errorMessage: "Enter the minor's date of birth",
    },
    {
      name: 'minorsdateofbirthandstatus_radios_1',
      type: 'radios',
      legend: 'Is the minor aged 16 or 17?',
      hint:
        'If the minor is 16 or 17 you will need to upload a letter on the next page showing the minor has consented to the change of name',
      required: true,
      errorMessage: 'Select whether the minor is aged 16 or 17',
      options: [
        { value: 'Yes', text: 'Yes' },
        { value: 'No', text: 'No' },
      ],
    },
  ],
  // Spec edge E10/E11.
  next: (answers) =>
    answers['minorsdateofbirthandstatus_radios_1'] === 'Yes'
      ? '/minorsconsentletter'
      : '/ajnationality',
};

export const MINORSCONSENTLETTER_PAGE: PageDefinition = {
  slug: '/minorsconsentletter',
  title: "Minor's letter of consent",
  pageType: 'singlequestion',
  backLink: '/minorsdateofbirthandstatus',
  fields: [
    {
      name: 'minorsconsentletter_multiupload_1',
      type: 'multiupload',
      label: "Minor's letter of consent",
      legendIsPageHeading: false,
      required: true,
      errorMessage: "Upload the minor's letter of consent",
      hint:
        'You can add up to 10 files. Each file must be smaller than 7MB. We accept PDF, JPG, PNG and Word documents.',
    },
  ],
  template: 'content/minors-consent-letter',
  next: () => '/minorsnationality',
};
