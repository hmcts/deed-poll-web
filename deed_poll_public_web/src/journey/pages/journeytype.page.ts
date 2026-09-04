/**
 * /journeytype — "Are you changing the name of an adult or a minor?"
 *
 * Spec: journey-map.md §4.4. Harness: P-1, P-1h, F-1, C-1, E1, E2, O-/journeytype,
 * I-req-/journeytype.
 *
 * Field names, option values and hint text are transcribed from the spec verbatim. Where
 * this page deviates from the capture, it is deliberate and noted inline.
 */
import { PageDefinition } from '../page-definition';

export const JOURNEYTYPE_PAGE: PageDefinition = {
  slug: '/journeytype',
  title: 'Are you changing the name of an adult or a minor?',
  pageType: 'singlequestion',
  // First page of the service, so no back link. The capture links back to the GOV.UK
  // guidance page; that is outside this service and would take the applicant out of it.
  backLink: null,
  fields: [
    {
      name: 'journeytype_radios_1',
      type: 'radios',
      legend: 'Are you changing the name of an adult or a minor?',
      // The legend is the page heading: one h1, announced once.
      legendIsPageHeading: true,
      required: true,
      // Message follows the GOV.UK error-message pattern ("Select…" for radios) rather
      // than the field-name-derived text power_app_nest's validator produces.
      errorMessage:
        'Select whether you are changing the name of an adult or a minor',
      options: [
        {
          value: 'Adult',
          text: 'Adult',
          hint: 'An adult is someone 18 years of age or older',
        },
        {
          value: 'Minor',
          text: 'Minor',
          hint: 'A minor is someone 17 years of age or younger',
        },
      ],
    },
  ],
  /**
   * Branching, per spec edges E1 and E2. Returns the next slug for a given set of answers.
   */
  next: (answers) =>
    answers['journeytype_radios_1'] === 'Minor'
      ? '/parentsdetails'
      : '/ajyourself',
};
