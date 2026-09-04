/**
 * Derives the British Nationality Act section from factual answers.
 *
 * Phase 5 redesign: replaces asking the applicant to pick a section with server-side
 * derivation from questions they can answer (naturalisation, place/date of birth,
 * conditional parental status).
 *
 * Policy sign-off assumed per BUILD-PLAN.md. The mapping in this file follows
 * nationality-act-screen-redesign.md §4 indicative logic.
 */

export interface CitizenshipAnswers {
  naturalisation?: string;
  placeofbirth?: string;
  dateofbirth?: { day?: string; month?: string; year?: string };
  parentstatusatbirth?: string;
  britishcitizen?: string;
  // For minors, DOB comes from minorsdateofbirthandstatus_date_1
  minorDateOfBirth?: { day?: string; month?: string; year?: string };
}

export interface DerivationResult {
  section: string | null; // e.g. "Section 1 (1)" or null if undetermined
  provenance: 'derived' | 'undetermined';
  explanation: string; // Plain language explanation for the Details component
}

/**
 * Country categorization helpers.
 *
 * In production, this would use the GOV.UK country register with proper data.
 * For prototype purposes, we include key examples of each category.
 */
const UK_COUNTRIES = ['United Kingdom', 'England', 'Scotland', 'Wales', 'Northern Ireland', 'UK'];
const BRITISH_OVERSEAS_TERRITORIES = [
  'Bermuda',
  'Gibraltar',
  'Cayman Islands',
  'British Virgin Islands',
  'Falkland Islands',
  'Montserrat',
  'Saint Helena',
  'Turks and Caicos Islands',
];
const COMMONWEALTH_COUNTRIES = [
  'Australia',
  'Canada',
  'India',
  'Jamaica',
  'Kenya',
  'New Zealand',
  'Nigeria',
  'Pakistan',
  'South Africa',
  'Sri Lanka',
  // ... full list would include all 56 Commonwealth nations
];

export function categorizeCountry(country: string): 'uk' | 'territory' | 'commonwealth' | 'elsewhere' {
  const normalized = country.trim().toLowerCase();

  if (UK_COUNTRIES.some(c => normalized.includes(c.toLowerCase()))) return 'uk';
  if (BRITISH_OVERSEAS_TERRITORIES.some(c => normalized === c.toLowerCase())) return 'territory';
  if (COMMONWEALTH_COUNTRIES.some(c => normalized === c.toLowerCase())) return 'commonwealth';

  return 'elsewhere';
}

export function parseDateOfBirth(dob?: { day?: string; month?: string; year?: string }): Date | null {
  if (!dob?.day || !dob?.month || !dob?.year) return null;

  const year = parseInt(dob.year, 10);
  const month = parseInt(dob.month, 10) - 1; // JS months are 0-indexed
  const day = parseInt(dob.day, 10);

  if (isNaN(year) || isNaN(month) || isNaN(day)) return null;

  return new Date(year, month, day);
}

export function deriveSection(answers: CitizenshipAnswers): DerivationResult {
  // Q1: Naturalisation certificate - immediate section 6(1)
  if (answers.naturalisation === 'Yes') {
    return {
      section: 'Section 6 (1)',
      provenance: 'derived',
      explanation:
        '<p class="govuk-body">You told us you have a certificate of naturalisation or registration.</p>' +
        '<p class="govuk-body">This means section 6(1) of the British Nationality Act 1981 applies to you.</p>',
    };
  }

  const placeOfBirth = answers.placeofbirth || '';
  const birthCategory = categorizeCountry(placeOfBirth);

  // Use minor DOB if available, otherwise adult DOB
  const dob = parseDateOfBirth(answers.minorDateOfBirth || answers.dateofbirth);

  if (!dob) {
    return {
      section: null,
      provenance: 'undetermined',
      explanation:
        '<p class="govuk-body">We need your date of birth to determine which section applies.</p>',
    };
  }

  const bornOnOrAfter1Jan1983 = dob >= new Date(1983, 0, 1);
  const bornOnOrAfter21May2002 = dob >= new Date(2002, 4, 21);
  const bornOnOrBefore31Dec1982 = dob <= new Date(1982, 11, 31);

  // Section 1(1) candidates: born on/after thresholds in UK or territory/commonwealth
  const isSection1Candidate =
    (birthCategory === 'uk' && bornOnOrAfter1Jan1983) ||
    ((birthCategory === 'territory' || birthCategory === 'commonwealth') && bornOnOrAfter21May2002);

  if (isSection1Candidate) {
    const parentStatus = answers.parentstatusatbirth;

    if (parentStatus === 'Yes') {
      return {
        section: 'Section 1 (1)',
        provenance: 'derived',
        explanation:
          `<p class="govuk-body">You told us:</p>` +
          `<ul class="govuk-list govuk-list--bullet">` +
          `<li>You were born in ${placeOfBirth}</li>` +
          `<li>Your date of birth is ${dob.getDate()}/${dob.getMonth() + 1}/${dob.getFullYear()}</li>` +
          `<li>When you were born, either of your parents was a British citizen or settled</li>` +
          `</ul>` +
          `<p class="govuk-body">This means section 1(1) of the British Nationality Act 1981 applies.</p>`,
      };
    }

    if (parentStatus === "I don't know") {
      return {
        section: null,
        provenance: 'undetermined',
        explanation:
          '<p class="govuk-body">You told us you don\'t know whether either parent was a British citizen or settled when you were born.</p>' +
          '<p class="govuk-body">We cannot determine which section applies without this information.</p>',
      };
    }

    // parentStatus === 'No', fall through to check other sections
  }

  // Section 11(1) candidates: born on/before 31 Dec 1982
  if (bornOnOrBefore31Dec1982 && (birthCategory === 'uk' || birthCategory === 'territory' || birthCategory === 'commonwealth')) {
    const isBritishCitizen = answers.britishcitizen;

    if (isBritishCitizen === 'Yes') {
      return {
        section: 'Section 11 (1)',
        provenance: 'derived',
        explanation:
          `<p class="govuk-body">You told us:</p>` +
          `<ul class="govuk-list govuk-list--bullet">` +
          `<li>You were born in ${placeOfBirth}</li>` +
          `<li>Your date of birth is ${dob.getDate()}/${dob.getMonth() + 1}/${dob.getFullYear()}</li>` +
          `<li>You are a British citizen</li>` +
          `</ul>` +
          `<p class="govuk-body">This means section 11(1) of the British Nationality Act 1981 applies.</p>`,
      };
    }

    if (isBritishCitizen === "I don't know") {
      return {
        section: null,
        provenance: 'undetermined',
        explanation:
          '<p class="govuk-body">You told us you don\'t know whether you are a British citizen.</p>' +
          '<p class="govuk-body">We cannot determine which section applies without this information.</p>',
      };
    }
  }

  // Section 37(1): citizen of territory or Commonwealth country (fallback)
  if (birthCategory === 'territory' || birthCategory === 'commonwealth') {
    return {
      section: 'Section 37 (1)',
      provenance: 'derived',
      explanation:
        `<p class="govuk-body">You told us you were born in ${placeOfBirth}, which is a ${birthCategory === 'territory' ? 'British overseas territory' : 'Commonwealth country'}.</p>` +
        `<p class="govuk-body">This means section 37(1) of the British Nationality Act 1981 applies.</p>`,
    };
  }

  // Born elsewhere or cannot determine
  return {
    section: null,
    provenance: 'undetermined',
    explanation:
      `<p class="govuk-body">Based on your answers, we cannot automatically determine which section of the British Nationality Act 1981 applies.</p>` +
      `<p class="govuk-body">Your application can still continue. A caseworker will review your citizenship evidence.</p>`,
  };
}
