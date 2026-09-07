/**
 * Citizenship questions for the derived-section redesign (Phase 5).
 *
 * Replaces the Act section picker with factual questions the applicant can answer.
 * The service derives the section server-side from these answers.
 *
 * See: nationality-act-screen-redesign.md §4, BUILD-PLAN.md Phase 5.
 */
import { PageDefinition } from '../page-definition';
import { categorizeCountry, parseDateOfBirth } from '../citizenship-derivation.service';

export const NATURALISATION_PAGE: PageDefinition = {
  slug: '/naturalisation',
  title: 'Do you have a certificate of naturalisation or registration?',
  pageType: 'singlequestion',
  backLink: '/ajnationality',
  fields: [
    {
      name: 'naturalisation_radios_1',
      type: 'radios',
      legend: 'Do you have a certificate of naturalisation or registration?',
      legendIsPageHeading: true,
      hint:
        'This is a document issued by the Home Office confirming you became a British citizen. You will need to upload a copy of it later in this application.',
      required: true,
      errorMessage:
        'Select whether you have a certificate of naturalisation or registration',
      options: [
        { value: 'Yes', text: 'Yes' },
        { value: 'No', text: 'No' },
        { value: "I'm not sure", text: "I'm not sure" },
      ],
    },
  ],
  // Yes → derived section 6(1), others → continue to place of birth
  next: (answers) =>
    answers['naturalisation_radios_1'] === 'Yes'
      ? '/citizenshipsection'
      : '/placeofbirth',
};

export const PLACEOFBIRTH_PAGE: PageDefinition = {
  slug: '/placeofbirth',
  title: 'Where were you born?',
  pageType: 'singlequestion',
  backLink: '/naturalisation',
  fields: [
    {
      name: 'placeofbirth_text_1',
      type: 'text',
      label: 'Where were you born?',
      legendIsPageHeading: true,
      hint:
        'Enter the country. If the country\'s name has changed since you were born, enter the name it has now.',
      required: true,
      errorMessage: 'Enter the country where you were born',
    },
  ],
  next: () => '/dateofbirth',
};

export const MINORSPLACEOFBIRTH_PAGE: PageDefinition = {
  slug: '/minorsplaceofbirth',
  title: 'Where was the minor born?',
  pageType: 'singlequestion',
  backLink: '/minorsnaturalisation',
  fields: [
    {
      name: 'placeofbirth_text_1',
      type: 'text',
      label: 'Where was the minor born?',
      legendIsPageHeading: true,
      hint:
        'Enter the country\'s name has changed since the minor was born, enter the name it has now.',
      required: true,
      errorMessage: 'Enter the country where the minor was born',
    },
  ],
  // MIN-8: Conditional routing for minors - use DOB from minorsdateofbirthandstatus_date_1
  next: (answers) => {
    const placeOfBirth = String(answers['placeofbirth_text_1'] || '');
    const dob = parseDateOfBirth(answers['minorsdateofbirthandstatus_date_1'] as any);
    const birthCategory = categorizeCountry(placeOfBirth);

    if (!dob) return '/citizenshipsection'; // Can't determine, proceed anyway

    const bornOnOrAfter1Jan1983 = dob >= new Date(1983, 0, 1);
    const bornOnOrAfter21May2002 = dob >= new Date(2002, 4, 21);

    // Minors are always born after 1983, so s.11(1) doesn't apply (MIN-2)
    // s.1(1) candidates: born on/after thresholds in UK or territory/commonwealth
    const isSection1Candidate =
      (birthCategory === 'uk' && bornOnOrAfter1Jan1983) ||
      ((birthCategory === 'territory' || birthCategory === 'commonwealth') &&
        bornOnOrAfter21May2002);

    if (isSection1Candidate) return '/parentstatusatbirth';

    // Out of scope - show explicit outcome (MIN-9)
    if (birthCategory === 'elsewhere') return '/cannot-use-this-service';

    // Otherwise, skip to derived section
    return '/citizenshipsection';
  },
};

export const DATEOFBIRTH_PAGE: PageDefinition = {
  slug: '/dateofbirth',
  title: 'What is your date of birth?',
  pageType: 'singlequestion',
  backLink: '/placeofbirth',
  fields: [
    {
      name: 'dateofbirth_date_1',
      type: 'date',
      legend: 'What is your date of birth?',
      legendIsPageHeading: true,
      hint: 'For example, 27 3 1982',
      required: true,
      errorMessage: 'Enter your date of birth',
    },
  ],
  // MIN-8: Conditional routing based on DOB + place of birth
  next: (answers) => {
    const placeOfBirth = String(answers['placeofbirth_text_1'] || '');
    const dob = parseDateOfBirth(answers['dateofbirth_date_1'] as any);
    const birthCategory = categorizeCountry(placeOfBirth);

    if (!dob) return '/citizenshipsection'; // Can't determine, proceed anyway

    const bornOnOrAfter1Jan1983 = dob >= new Date(1983, 0, 1);
    const bornOnOrAfter21May2002 = dob >= new Date(2002, 4, 21);
    const bornOnOrBefore31Dec1982 = dob <= new Date(1982, 11, 31);

    // s.1(1) candidates: born on/after thresholds in UK or territory/commonwealth
    const isSection1Candidate =
      (birthCategory === 'uk' && bornOnOrAfter1Jan1983) ||
      ((birthCategory === 'territory' || birthCategory === 'commonwealth') &&
        bornOnOrAfter21May2002);

    if (isSection1Candidate) return '/parentstatusatbirth';

    // s.11(1) candidates: born on/before 31 Dec 1982
    if (
      bornOnOrBefore31Dec1982 &&
      (birthCategory === 'uk' ||
        birthCategory === 'territory' ||
        birthCategory === 'commonwealth')
    ) {
      return '/britishcitizen';
    }

    // Out of scope - show explicit outcome (MIN-9)
    if (birthCategory === 'elsewhere') return '/cannot-use-this-service';

    // Otherwise, skip to derived section
    return '/citizenshipsection';
  },
};

export const PARENTSTATUSATBIRTH_PAGE: PageDefinition = {
  slug: '/parentstatusatbirth',
  title: 'Parent status at birth',
  pageType: 'singlequestion',
  backLink: '/dateofbirth',
  fields: [
    {
      name: 'parentstatusatbirth_radios_1',
      type: 'radios',
      legend:
        'When the minor was born, was either of their parents a British citizen, or settled in the UK or in the country where they were born?',
      legendIsPageHeading: false,
      required: true,
      errorMessage: 'Select whether either parent was a British citizen or settled',
      options: [
        { value: 'Yes', text: 'Yes' },
        { value: 'No', text: 'No' },
        { value: "I don't know", text: "I don't know" },
      ],
    },
  ],
  next: () => '/citizenshipsection',
};

export const BRITISHCITIZEN_PAGE: PageDefinition = {
  slug: '/britishcitizen',
  title: 'Are you a British citizen?',
  pageType: 'singlequestion',
  backLink: '/dateofbirth',
  fields: [
    {
      name: 'britishcitizen_radios_1',
      type: 'radios',
      legend: 'Are you a British citizen?',
      legendIsPageHeading: true,
      required: true,
      errorMessage: 'Select whether you are a British citizen',
      options: [
        { value: 'Yes', text: 'Yes' },
        { value: 'No', text: 'No' },
        { value: "I don't know", text: "I don't know" },
      ],
    },
  ],
  next: () => '/citizenshipsection',
};

export const CITIZENSHIPSECTION_PAGE: PageDefinition = {
  slug: '/citizenshipsection',
  title: 'Your citizenship under the British Nationality Act 1981',
  pageType: 'content',
  backLink: '/parentstatusatbirth',
  fields: [],
  template: 'content/citizenship-section',
  // Route to supporting documents (adult or minor)
  next: (answers) =>
    answers['journeytype_radios_1'] === 'Minor'
      ? '/onbehalfofminordeclaration'
      : '/ajuploadsupportinginfo',
};

export const CANNOT_USE_SERVICE_PAGE: PageDefinition = {
  slug: '/cannot-use-this-service',
  title: 'You may not be able to use this service',
  pageType: 'content',
  backLink: '/placeofbirth',
  fields: [],
  template: 'content/cannot-use-service',
  next: () => '/citizenshipsection', // Allow them to continue anyway
};

export const MINORSNATURALISATION_PAGE: PageDefinition = {
  slug: '/minorsnaturalisation',
  title: 'Does the minor have a certificate of naturalisation or registration?',
  pageType: 'singlequestion',
  backLink: '/minorsnationality',
  fields: [
    {
      name: 'naturalisation_radios_1',
      type: 'radios',
      legend:
        'Does the minor have a certificate of naturalisation or registration?',
      legendIsPageHeading: true,
      hint:
        'This is a document issued by the Home Office confirming the minor became a British citizen. You will need to upload a copy of it later in this application.',
      required: true,
      errorMessage:
        'Select whether the minor has a certificate of naturalisation or registration',
      options: [
        { value: 'Yes', text: 'Yes' },
        { value: 'No', text: 'No' },
        { value: "I'm not sure", text: "I'm not sure" },
      ],
    },
  ],
  next: (answers) =>
    answers['naturalisation_radios_1'] === 'Yes'
      ? '/citizenshipsection'
      : '/minorsplaceofbirth',
};
