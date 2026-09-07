/**
 * The shared tail: declarations, supporting documents, contact details, check answers.
 *
 * Spec: journey-map.md §6. From /ajnationality onward every journey is identical apart from
 * which supporting-documents content page it passes through and the minor's extra
 * declaration — so this is written once.
 */
import { PageDefinition } from '../page-definition';

export const ONBEHALFOFMINORDECLARATION_PAGE: PageDefinition = {
  slug: '/onbehalfofminordeclaration',
  title: 'Make a declaration on behalf of the minor',
  pageType: 'multiplequestions',
  backLink: '/ajnationalityact',
  fields: [
    {
      name: 'onbehalfofminordeclaration_checkboxes_1',
      type: 'checkboxes',
      legend: 'Declaration',
      required: true,
      errorMessage:
        'You must agree to the declaration to continue with the application',
      options: [
        {
          value:
            'By ticking this box I/we hereby declare on behalf of the minor that I/we agree to the above statements.',
          text:
            'By ticking this box I/we hereby declare on behalf of the minor that I/we agree to the above statements.',
        },
      ],
    },
  ],
  template: 'content/minor-declaration',
  next: () => '/supporting-documents-if-applying-to-change-the-name-of-a-minor',
};

/** Adult supporting-documents guidance. Content page: no fields. */
export const ADULT_SUPPORTING_INFO_PAGE: PageDefinition = {
  slug: '/ajuploadsupportinginfo',
  title: 'Supporting documents for an adult',
  pageType: 'content',
  backLink: '/ajnationalityact',
  fields: [],
  template: 'content/adult-supporting-documents',
  next: () => '/ajuploadsupporting',
};

/** Minor supporting-documents guidance. Content page: no fields. */
export const MINOR_SUPPORTING_INFO_PAGE: PageDefinition = {
  slug: '/supporting-documents-if-applying-to-change-the-name-of-a-minor',
  title: 'Supporting documents for a minor',
  pageType: 'content',
  backLink: '/onbehalfofminordeclaration',
  fields: [],
  template: 'content/minor-supporting-documents',
  next: () => '/ajuploadsupporting',
};

export const UPLOAD_SUPPORTING_PAGE: PageDefinition = {
  slug: '/ajuploadsupporting',
  title: 'Upload your supporting documents',
  pageType: 'singlequestion',
  backLink: '/ajuploadsupportinginfo',
  fields: [
    {
      name: 'ajuploadsupporting_multiupload_1',
      type: 'multiupload',
      label: 'Upload your supporting documents',
      legendIsPageHeading: false,
      hint:
        'You can add up to 10 files. Each file must be smaller than 7MB. We accept PDF, JPG, PNG and Word documents.',
      required: true,
      errorMessage: 'Select a file to upload',
    },
  ],
  template: 'content/upload-documents',
  next: () => '/ajconsent',
};

export const AJCONSENT_PAGE: PageDefinition = {
  slug: '/ajconsent',
  // Slugged "consent" but it is a truth declaration, not a consent capture — spec defect D9.
  // A minor application passes through BOTH this and /onbehalfofminordeclaration, which is
  // why the capture's check-answers shows two rows both labelled "Declaration".
  title: 'Declaration',
  pageType: 'singlequestion',
  backLink: '/ajuploadsupporting',
  fields: [
    {
      name: 'ajconsent_checkboxes_1',
      type: 'checkboxes',
      legend: 'Declaration',
      legendIsPageHeading: true,
      required: true,
      errorMessage: 'You must confirm the declaration to continue',
      options: [
        {
          value:
            'By ticking this box, I declare that all the information provided is true and documents provided are genuine',
          text:
            'By ticking this box, I declare that all the information provided is true and documents provided are genuine',
        },
      ],
    },
  ],
  next: () => '/submittersemailaddress',
};

export const SUBMITTERS_EMAIL_PAGE: PageDefinition = {
  slug: '/submittersemailaddress',
  title: 'Email address',
  pageType: 'singlequestion',
  backLink: '/ajconsent',
  fields: [
    {
      name: 'submittersemailaddress_email_1',
      type: 'email',
      label: 'Email address',
      legendIsPageHeading: true,
      hint:
        'Enter the email address you would like all correspondence regarding this application sent to.',
      required: true,
      maxLength: 256,
      errorMessage: 'Enter an email address',
      autocomplete: 'email',
    },
  ],
  next: () => '/contacttelephonenumber',
};

export const CONTACT_NUMBER_PAGE: PageDefinition = {
  slug: '/contacttelephonenumber',
  title: 'Contact number',
  pageType: 'singlequestion',
  backLink: '/submittersemailaddress',
  fields: [
    {
      name: 'contacttelephonenumber_number_1',
      // Spec defect D1: the capture types this as `number` with numeric-only server
      // validation, rejecting the leading '+', spaces and parentheses people routinely type,
      // and offering no numeric keypad. `tel` with autocomplete is the GOV.UK pattern. This
      // is a Phase 4 fix applied early, because reproducing it then undoing it would mean
      // writing a validation rule specifically to be deleted.
      type: 'tel',
      label: 'Contact number',
      legendIsPageHeading: true,
      hint:
        'Enter the contact number of the person submitting this application. We may contact you regarding the application.',
      required: true,
      widthClass: '20',
      errorMessage: 'Enter a contact number',
      autocomplete: 'tel',
    },
  ],
  next: () => '/check-answers',
};

export const CHECK_ANSWERS_PAGE: PageDefinition = {
  slug: '/check-answers',
  title: 'Check your answers',
  pageType: 'checkanswers',
  backLink: '/contacttelephonenumber',
  fields: [],
  template: 'check-answers',
  // POST /check-answers is handled by its own controller method (sendApplication), which writes
  // the record and redirects to /application-sent — so this next() is never consulted for a
  // successful submission. It stays pointing here because walkRoute() in check-answers.ts uses
  // next() to reconstruct the applicant's route, and reaching this slug is its terminating
  // condition for a complete journey.
  next: () => '/check-answers',
};
