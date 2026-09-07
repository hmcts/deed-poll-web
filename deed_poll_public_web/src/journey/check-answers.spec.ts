/**
 * Guards the check-answers summary against showing answers from an abandoned branch.
 *
 * Phase 1 shipped a summary filtered only on "does an answer exist", so changing a routing
 * answer left the old branch's questions on the page: answering Adult → "changing my own
 * name", then switching to Minor, still showed "Are you applying to change your own name?" —
 * a question the minor journey never asks. A reviewer of their own answers would see a
 * question they had not been asked, and submission would carry it.
 *
 * Found in adversarial review of Phase 1. Answers are deliberately NOT deleted when a branch
 * is abandoned (an applicant switching back should find them intact); the summary reconstructs
 * the current route instead.
 */
import { buildAnswerGroups, journeyStatus } from './check-answers';
import { JourneyState } from './journey-session';

function state(answers: Record<string, string>): JourneyState {
  return { answers, visited: [] };
}

/** A complete adult own-name journey, apart from the upload. */
const ADULT_ANSWERS: Record<string, string> = {
  journeytype_radios_1: 'Adult',
  ajyourself_radios_1: 'Yes, I am changing my own name',
  ajnewname_text_1: 'Alexandra',
  ajnewname_text_3: 'Okonkwo',
  ajoldname_text_1: 'Alexander',
  ajoldname_text_3: 'Smith',
  ajcurrentstatus_radios_1: 'Married/civil partnership',
  ajnationality_radios_1: 'British citizen',
  ajnationalityact_radios_1: 'Section 1 (1)',
  ajconsent_checkboxes_1: 'agreed',
  submittersemailaddress_email_1: 'a@example.com',
  contacttelephonenumber_number_1: '+44 7700 900123',
};

const ADULT_ADDRESS = {
  address_line_one: '12 Cedar Road',
  city: 'Leeds',
  postcode: 'LS1 4AB',
  country: 'England',
};

/** Every row label on the summary, flattened. */
function labels(s: JourneyState): string[] {
  return buildAnswerGroups(s).flatMap((g) => g.rows.map((r) => r.key.text));
}

describe('buildAnswerGroups', () => {
  it('shows nothing when no questions have been answered', () => {
    expect(buildAnswerGroups(state({}))).toEqual([]);
  });

  it('shows the first answer once given', () => {
    expect(labels(state({ journeytype_radios_1: 'Adult' }))).toEqual([
      'Are you changing the name of an adult or a minor?',
    ]);
  });

  it('does NOT show an abandoned branch answer after switching Adult to Minor', () => {
    // The adult-only question was answered, then the routing answer changed.
    const s = state({
      journeytype_radios_1: 'Minor',
      ajyourself_radios_1: 'Yes, I am changing my own name',
    });
    const shown = labels(s);
    expect(shown).toContain('Are you changing the name of an adult or a minor?');
    expect(shown).not.toContain('Are you applying to change your own name?');
  });

  it('does NOT show the additional-parent answers when the applicant says there is one parent', () => {
    const s = state({
      journeytype_radios_1: 'Minor',
      parentsdetails_text_5: 'Alex',
      parentsdetails_text_4: 'Sample',
      parentsdetails_text_2: 'father',
      parentsdetails_radios_1: 'No',
      additionalparentdetails_text_1: 'Ada',
    });
    expect(labels(s)).not.toContain("Additional parent or guardian's forenames");
  });

  it('DOES show the additional-parent answers when there is more than one parent', () => {
    const s = state({
      journeytype_radios_1: 'Minor',
      parentsdetails_text_5: 'Alex',
      parentsdetails_text_4: 'Sample',
      parentsdetails_text_2: 'father',
      parentsdetails_address_1: { address_line_one: '1 Example Street' } as never,
      parentsdetails_radios_1: 'Yes',
      additionalparentdetails_text_1: 'Ada',
      additionalparentdetails_text_3: 'Sample',
      additionalparentdetails_text_4: 'mother',
    });
    expect(labels(s)).toContain("Additional parent or guardian's forenames");
  });

  it('does not show the minor consent letter when the minor is under 16', () => {
    const s = state({
      journeytype_radios_1: 'Minor',
      minorsdateofbirthandstatus_radios_1: 'No',
      minorsconsentletter_multiupload_1: 'letter.pdf',
    });
    expect(labels(s)).not.toContain("Minor's letter of consent");
  });

  it('disambiguates the two declarations a minor application collects', () => {
    // Spec defect D9: the captured service labels both rows "Declaration".
    const s = state({
      journeytype_radios_1: 'Minor',
      onbehalfofminordeclaration_checkboxes_1: 'agreed',
      ajconsent_checkboxes_1: 'agreed',
    });
    const shown = labels(s);
    expect(shown.filter((l) => l === 'Declaration')).toHaveLength(0);
  });

  it('renders an address in postal order, skipping blank parts', () => {
    const s = state({
      journeytype_radios_1: 'Adult',
      ajyourself_radios_1: 'Yes, I am changing my own name',
      ajnewname_text_1: 'Alex',
      ajnewname_text_3: 'Sample',
      ajoldname_text_1: 'Alexis',
      ajoldname_text_3: 'Sample',
      applicantsaddress_address_1: {
        address_line_one: '1 Example Street',
        city: 'Exampleton',
        postcode: 'AA1 1AA',
        country: 'United Kingdom',
      } as never,
    });
    const groups = buildAnswerGroups(s);
    const row = groups
      .flatMap((g) => g.rows)
      .find((r) => r.key.text === "Applicant's address");
    expect(row).toBeDefined();
    expect((row?.value as { text: string }).text).toBe(
      '1 Example Street, Exampleton, AA1 1AA, United Kingdom',
    );
  });

  it('formats a date of birth as a readable date', () => {
    // The route walk stops at the first unanswered required page, so the minor journey's
    // earlier pages must be answered for the DOB page to be reached at all.
    const s = state({
      journeytype_radios_1: 'Minor',
      parentsdetails_text_5: 'Alex',
      parentsdetails_text_4: 'Sample',
      parentsdetails_text_2: 'father',
      parentsdetails_address_1: { address_line_one: '1 Example Street' } as never,
      parentsdetails_radios_1: 'No',
      minorsnewname_text_1: 'Alexis',
      minorsnewname_text_3: 'Sample',
      minorsoldname_text_1: 'Alex',
      minorsoldname_text_3: 'Sample',
      minorsmaritalstatus_radios_1: 'No',
      minorsdateofbirthandstatus_number_1: '15',
      minorsdateofbirthandstatus_date_1: {
        day: '1',
        month: '2',
        year: '2010',
      } as never,
      minorsdateofbirthandstatus_radios_1: 'No',
    });
    const row = buildAnswerGroups(s)
      .flatMap((g) => g.rows)
      .find((r) => r.key.text === "Minor's date of birth");
    expect((row?.value as { text: string }).text).toBe('1 February 2010');
  });

  it('gives every row a Change link naming what it changes', () => {
    const s = state({ journeytype_radios_1: 'Adult' });
    for (const row of buildAnswerGroups(s).flatMap((g) => g.rows)) {
      const item = row.actions?.items[0];
      expect(item?.text).toBe('Change');
      expect(item?.href).toMatch(/^\//);
      // GOV.UK: a screen-reader user hearing a list of "Change" links must be able to tell
      // them apart.
      expect(item?.visuallyHiddenText?.length ?? 0).toBeGreaterThan(0);
    }
  });
});

/**
 * Completeness, which Phase 3 made load-bearing.
 *
 * Until submission existed, `journeyStatus().complete` only chose between two blocks of copy, so a
 * wrong answer was invisible. It now gates the write in both the template and the POST handler —
 * so a page wrongly judged unanswered means an applicant who has filled in everything is told
 * "you still have questions to answer" and has NO WAY TO SUBMIT AT ALL. Found by walking the live
 * journey end to end; no unit test covered it.
 */
describe('journeyStatus', () => {
  /** Everything except the upload page's file. */
  const withoutFile: JourneyState = {
    answers: { ...ADULT_ANSWERS, applicantsaddress_address_1: ADULT_ADDRESS },
    visited: [],
    uploads: {},
  };

  it('counts an upload page as answered when a file is held', () => {
    // Files live in state.uploads, NOT state.answers — an upload accumulates across requests
    // where every other answer replaces its predecessor. Testing only `answers` therefore made
    // /ajuploadsupporting permanently unanswered and every application permanently unsubmittable.
    const complete: JourneyState = {
      ...withoutFile,
      uploads: {
        ajuploadsupporting_multiupload_1: [
          { originalName: 'passport.pdf', mimeType: 'application/pdf', sizeBytes: 1024 },
        ],
      },
    };
    expect(journeyStatus(complete)).toEqual({ complete: true, nextPage: null });
  });

  it('still blocks submission, and points at the upload page, when no file is held', () => {
    // The other direction matters just as much: submitting with no evidence would put an
    // unworkable case on a caseworker's desk.
    expect(journeyStatus(withoutFile)).toEqual({
      complete: false,
      nextPage: '/ajuploadsupporting',
    });
  });

  it('names the first unanswered page, not merely that something is missing', () => {
    const early: JourneyState = {
      answers: { journeytype_radios_1: 'Adult' },
      visited: [],
      uploads: {},
    };
    expect(journeyStatus(early).nextPage).toBe('/ajyourself');
  });
});

describe('buildAnswerGroups — upload rows', () => {
  /** Two files held on the adult upload page, on an otherwise complete journey. */
  const withFiles: JourneyState = {
    answers: { ...ADULT_ANSWERS, applicantsaddress_address_1: ADULT_ADDRESS as never },
    visited: [],
    uploads: {
      ajuploadsupporting_multiupload_1: [
        { originalName: 'passport.pdf', mimeType: 'application/pdf', sizeBytes: 1024 },
        { originalName: 'utility-bill.jpg', mimeType: 'image/jpeg', sizeBytes: 2048 },
      ],
    },
  };

  function uploadRow(s: JourneyState): { text: string } | undefined {
    const row = buildAnswerGroups(s)
      .flatMap((g) => g.rows)
      .find((r) => r.key.text === 'Upload your supporting documents');
    return row?.value as { text: string } | undefined;
  }

  it('lists the filenames the applicant attached', () => {
    // The whole purpose of this page is confirming what you are about to send. Reading
    // state.answers rendered "Not provided" while two files were held — telling the applicant
    // their evidence was missing when it was not, and inviting them to re-upload it.
    expect(uploadRow(withFiles)?.text).toBe('passport.pdf, utility-bill.jpg');
  });

  it('omits the row entirely when no file is held, and says where to continue', () => {
    const none: JourneyState = { ...withFiles, uploads: {} };
    // Not a "Not provided" row: the route walk stops at the first unanswered page, so an empty
    // upload page is off the summary exactly as any other unanswered page is. What the applicant
    // gets instead is the inset pointing them at it — one mechanism for "outstanding", not two.
    expect(uploadRow(none)).toBeUndefined();
    expect(journeyStatus(none).nextPage).toBe('/ajuploadsupporting');
  });
});
