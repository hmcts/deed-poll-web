/**
 * Adult journey entry and the three sub-branch pages.
 *
 * Spec: journey-map.md §4. Field names, option values and hint text are transcribed
 * verbatim from the captures; deviations are noted inline and in DECISIONS.md D3.
 */
import { PageDefinition } from '../page-definition';

export const AJYOURSELF_PAGE: PageDefinition = {
  slug: '/ajyourself',
  title: 'Are you applying to change your own name?',
  pageType: 'singlequestion',
  backLink: '/journeytype',
  fields: [
    {
      name: 'ajyourself_radios_1',
      type: 'radios',
      legend: 'Are you applying to change your own name?',
      legendIsPageHeading: true,
      required: true,
      errorMessage: 'Select whether you are applying to change your own name',
      options: [
        { value: 'Yes, I am changing my own name', text: 'Yes, I am changing my own name' },
        {
          value: "No, I am a legal representative changing a client's name",
          text: "No, I am a legal representative changing a client's name",
        },
        {
          value:
            'No, I am completing this form on behalf of someone else, who is unable to complete the form',
          text:
            'No, I am completing this form on behalf of someone else, who is unable to complete the form',
          hint:
            "You will be asked to upload a consent letter on the next page to confirm you have the applicant's consent to make the application",
        },
      ],
    },
  ],
  // Spec edges E3/E4/E5.
  next: (answers) => {
    const a = answers['ajyourself_radios_1'];
    if (a === 'Yes, I am changing my own name') return '/ajnewname';
    if (a === "No, I am a legal representative changing a client's name") {
      return '/legalrepresentative';
    }
    return '/consentlettertolodgeonbehalfofanadult';
  },
};

export const CONSENT_LETTER_PAGE: PageDefinition = {
  slug: '/consentlettertolodgeonbehalfofanadult',
  title: 'Consent letter',
  pageType: 'singlequestion',
  backLink: '/ajyourself',
  fields: [
    {
      name: 'consentlettertolodgeonbehalfofanadult_multiupload_1',
      type: 'multiupload',
      label: 'Consent letter',
      legendIsPageHeading: false,
      required: true,
      errorMessage: 'Upload a consent letter signed by the applicant',
      hint:
        'You can add up to 10 files. Each file must be smaller than 7MB. We accept PDF, JPG, PNG and Word documents.',
    },
  ],
  template: 'content/consent-letter',
  next: () => '/legalrepresentative',
};

export const LEGAL_REPRESENTATIVE_PAGE: PageDefinition = {
  slug: '/legalrepresentative',
  title: 'Your details',
  pageType: 'multiplequestions',
  // Reached from /ajyourself (legal rep) or the consent letter page (on behalf). The back
  // link shows the legal-rep predecessor; a per-branch back link needs journey history,
  // which is a Phase 2 concern.
  backLink: '/ajyourself',
  fields: [
    {
      name: 'legalrepresentative_text_1',
      type: 'text',
      label: 'Full name',
      required: true,
      errorMessage: 'Enter your full name',
      autocomplete: 'name',
    },
    {
      name: 'legalrepresentative_email_1',
      type: 'email',
      label: 'Email address',
      hint:
        'We will use this email address to contact you if there are any queries with the application',
      required: true,
      maxLength: 256,
      errorMessage: 'Enter your email address',
      autocomplete: 'email',
    },
    {
      name: 'legalrepresentative_address_1',
      type: 'address',
      legend: 'Address',
      required: true,
      errorMessage: 'Enter your address',
    },
  ],
  next: () => '/ajnewname',
};
