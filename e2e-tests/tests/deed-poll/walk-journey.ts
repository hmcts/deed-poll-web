/**
 * Walking the adult journey, as one applicant's answers, on any of its three branches, and the minor journey.
 *
 * Every journey spec needs the same pages answered before it reaches the part it is actually about, so the
 * walk is here rather than copied into each. The branches differ only in what `/ajyourself` is answered and
 * the one or two pages it routes to before `/ajnewname`; the rest of the walk is shared. Every step is asserted on the way through — the URL
 * it landed on and its accessibility — so a spec that fails partway names the page that broke rather
 * than reporting that the confirmation never appeared.
 *
 * Locators are by role and by label, never by CSS class or test id, so the walk only passes while the
 * questions are still reachable the way an assistive technology reaches them. A renamed GOV.UK class
 * does not break these tests; a legend that stops being a label does.
 */
import { expect, type Page } from "@playwright/test";
import { expectNoAccessibilityViolations } from "./accessibility.js";
import { signIn } from "./sign-in.js";

/** Every journey page leaves on Continue, from `journey-question.njk`. */
const CONTINUE = "Continue";

export const CHECK_ANSWERS_PATH = "/check-answers";

/** A `KBDP{year}-{serial}` reference, allocated by the API and never built in this repo. */
export const REFERENCE_PATTERN = /^KBDP\d{4}-\d+$/;

/** The return route GOV.UK Pay sends the citizen back to, with the draft's id. */
const PAYMENT_RETURN_PATTERN = /^\/payment-return\/[^/]+$/;

/** The heading check your answers shows while any held file has not been stored by the api. */
const UNSTORED_EVIDENCE_HEADING = "You cannot send this application online yet";

const NEW_FORENAMES = "Alex";
const NEW_SURNAME = "Rivers";
const OLD_FORENAMES = "Alexander";
const OLD_MIDDLE_NAMES = "John";
const OLD_SURNAME = "Smith";
const CORRESPONDENCE_EMAIL = "alex.rivers@example.com";
const REPRESENTATIVE_NAME = "Jordan Lee";
const REPRESENTATIVE_EMAIL = "jordan.lee@example.com";

/**
 * The declaration on `/ajconsent`, verbatim.
 *
 * Spelled out rather than located as "the only checkbox on the page": it is the text the applicant is
 * agreeing to on a legal name-change record, and a test that ticks whatever box it finds would keep
 * passing if the wording were replaced.
 */
const DECLARATION = "By ticking this box, I declare that all the information provided is true and documents provided are genuine";

/** The minor walk's names, each distinct so a summary row can be found by its text alone. */
export const MINOR_NAMES = {
  parentForenames: "Jamie",
  parentSurname: "Stone",
  newForenames: "Robin",
  newSurname: "Ash",
  oldForenames: "Robyn",
  oldSurname: "Hale"
} as const;

export const SECOND_PARENT_FORENAMES = "Casey";
const SECOND_PARENT_SURNAME = "Brook";
export const MINOR_CONSENT_LETTER = "minor-consent-letter.pdf";
const MINOR_SUPPORTING_DOCUMENTS_PATH = "/supporting-documents-if-applying-to-change-the-name-of-a-minor";

/** The declaration on `/onbehalfofminordeclaration`, verbatim, for the reason `DECLARATION` is. */
const MINOR_DECLARATION = "By ticking this box I/we hereby declare on behalf of the minor that I/we agree to the above statements.";

export const COURT_CONSIDERATION_PATH = "/courtconsideration";

/** The exclusive answer to `/courtconsideration`, which keeps its evidence page off the route. */
export const NOTHING_FOR_THE_COURT = "No, there is nothing else";

/** What `/ajyourself` is answered, and the pages that answer routes through before `/ajnewname`, per branch. */
const BRANCHES: Readonly<Record<AdultBranch, readonly JourneyStep[]>> = {
  "own-name": [{ path: "/ajyourself", fill: (page) => checkRadio(page, "Yes, I am changing my own name") }],
  "legal-rep": [
    { path: "/ajyourself", fill: (page) => checkRadio(page, "No, I am a legal representative changing a client's name") },
    { path: "/legalrepresentative", fill: fillRepresentativeDetails, expectBackLink: "/ajyourself" }
  ],
  "on-behalf": [
    {
      path: "/ajyourself",
      fill: (page) => checkRadio(page, "No, I am completing this form on behalf of someone else, who is unable to complete the form")
    },
    {
      path: "/consentlettertolodgeonbehalfofanadult",
      fill: (page) => attach(page, "consent-letter.pdf"),
      button: "Upload file",
      expectBackLink: "/ajyourself"
    },
    { path: "/consentlettertolodgeonbehalfofanadult", expectVisible: "consent-letter.pdf" },
    // The fallback back link is `/ajyourself`; on this branch the visited trail has to win over it.
    { path: "/legalrepresentative", fill: fillRepresentativeDetails, expectBackLink: "/consentlettertolodgeonbehalfofanadult" }
  ]
};

/**
 * The adult's own details after the branch, before the citizenship chain.
 */
const ADULT_DETAILS_STEPS: readonly JourneyStep[] = [
  {
    path: "/ajnewname",
    fill: async (page) => {
      await fill(page, "Applicant's new forenames", NEW_FORENAMES);
      await fill(page, "Applicant's new surname", NEW_SURNAME);
    }
  },
  {
    path: "/ajoldname",
    fill: async (page) => {
      await fill(page, "Applicant's old forenames", OLD_FORENAMES);
      await fill(page, "Applicant's old middle names (optional)", OLD_MIDDLE_NAMES);
      await fill(page, "Applicant's old surname", OLD_SURNAME);
    }
  },
  {
    path: "/applicantsaddress",
    fill: async (page) => {
      await fill(page, "Address line 1", "1 High Street");
      await fill(page, "Town or city", "London");
      await fill(page, "Postcode", "SW1A 1AA");
      await fill(page, "Country", "United Kingdom");
    }
  },
  { path: "/ajcurrentstatus", fill: (page) => checkRadio(page, "Single, never married and never registered in a civil partnership") }
];

/**
 * The adult's citizenship chain, up to the supporting-documents guidance.
 *
 * `/britishcitizen` is absent because it is the other limb of the branch this date of birth takes:
 * someone born in the UK in 1990 is asked about their parents' status instead. Both limbs are covered by
 * the journey lib's own tests; a second walk here would be a second journey, which
 * `.claude/rules/testing.md` says not to write.
 */
const ADULT_CITIZENSHIP_STEPS: readonly JourneyStep[] = [
  { path: "/ajnationality", fill: (page) => checkRadio(page, "British citizen") },
  { path: "/naturalisation", fill: (page) => checkRadio(page, "No") },
  {
    path: "/placeofbirth",
    // A `<select>` over the country register, which is the no-JavaScript baseline for NAT-7. Selecting by
    // its visible label rather than by value asserts the register is offered in the applicant's language.
    fill: (page) => page.getByLabel("Which country were you born in?").selectOption({ label: "England" })
  },
  {
    path: "/dateofbirth",
    fill: async (page) => {
      await fill(page, "Day", "14");
      await fill(page, "Month", "6");
      await fill(page, "Year", "1990");
    }
  },
  { path: "/parentstatusatbirth", fill: (page) => checkRadio(page, "Yes") },
  // Derived from the answers above and shown for information, so there is nothing to answer.
  { path: "/citizenshipsection" },
  { path: "/ajuploadsupportinginfo" }
];

/** The supporting documents every journey uploads, adult or minor, leaving the browser on `/courtconsideration`. */
const SUPPORTING_UPLOAD_STEPS: readonly JourneyStep[] = [
  // Attaching a file is its own round-trip, which is what makes the affordance work without JavaScript, and each one
  // is sent to the api as it is attached. The first file is attached by mistake and removed, which deletes it at the
  // api too; the page then lists only what the api still holds.
  { path: "/ajuploadsupporting", fill: (page) => attach(page, "wrong-document.pdf"), button: "Upload file" },
  { path: "/ajuploadsupporting", expectVisible: "wrong-document.pdf", button: "Remove" },
  {
    path: "/ajuploadsupporting",
    expectAbsent: "wrong-document.pdf",
    fill: (page) => attach(page, "proof-of-citizenship.pdf"),
    button: "Upload file"
  },
  // The same page again, now listing the stored file — a further rendering, so a further accessibility assertion —
  // and this time Continue moves the journey on.
  { path: "/ajuploadsupporting", expectVisible: "proof-of-citizenship.pdf" }
];

/** The pages after the question for the court, from `/ajconsent` to the summary. Back links are the caller's. */
const DECLARATION_STEPS: readonly JourneyStep[] = [
  { path: "/ajconsent", fill: (page) => page.getByRole("checkbox", { name: DECLARATION }).check() },
  { path: "/submittersemailaddress", fill: (page) => fill(page, "Email address", CORRESPONDENCE_EMAIL) },
  { path: "/contacttelephonenumber", fill: (page) => fill(page, "Contact number", "07700 900123") }
];

/** The pages every journey ends on, adult or minor, in the order the journey serves them. */
const TAIL_STEPS: readonly JourneyStep[] = [
  ...SUPPORTING_UPLOAD_STEPS,
  // Nothing for the court, so the optional evidence page is off the route and `/ajconsent` goes back to the question.
  { path: COURT_CONSIDERATION_PATH, fill: (page) => checkBox(page, NOTHING_FOR_THE_COURT), expectBackLink: "/ajuploadsupporting" },
  { ...DECLARATION_STEPS[0], expectBackLink: COURT_CONSIDERATION_PATH },
  ...DECLARATION_STEPS.slice(1)
];

/**
 * Answer every question of the adult journey on one branch, leaving the browser on the summary.
 *
 * Starts with its own navigation rather than assuming where the caller left the browser, so a spec that
 * checked something on the entry page first does not have to put the URL back.
 */
export async function walkToCheckAnswers(page: Page, branch: AdultBranch = "own-name"): Promise<void> {
  // Every journey page needs a signed-in citizen, and signing in lands on the first question.
  await signIn(page);
  await walk(page, [...adultStepsToSupportingUpload(branch), ...TAIL_STEPS.slice(1)]);
  await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
}

/**
 * Answer the own-name adult journey as far as the question for the court, leaving the browser on
 * `/courtconsideration` for the caller to answer. `walkFromDeclarationToCheckAnswers` finishes the walk.
 */
export async function walkToCourtConsideration(page: Page): Promise<void> {
  await signIn(page);
  await walk(page, [...adultStepsToSupportingUpload("own-name"), ...SUPPORTING_UPLOAD_STEPS.slice(1)]);
  await expect(page).toHaveURL(COURT_CONSIDERATION_PATH);
}

/** From `/ajconsent` to the summary, asserting `/ajconsent` goes back to `backLink`: the last page the route passed. */
export async function walkFromDeclarationToCheckAnswers(page: Page, backLink: string): Promise<void> {
  await walk(page, [{ ...DECLARATION_STEPS[0], expectBackLink: backLink }, ...DECLARATION_STEPS.slice(1)]);
  await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
}

/**
 * Answer every question of the minor journey (`journey-map.md` §5), leaving the browser on the summary.
 *
 * The date of birth is relative to today, so the walk never ages out: an under-16 minor is born on 1 January ten years
 * ago and a 16-or-17-year-old on 1 January seventeen years ago, which only the second routes through
 * `/minorsconsentletter`. The back links asserted are the ones that prove the routing: the optional pages are on the
 * route exactly when they are taken, and `/dateofbirth` is never asked.
 */
export async function walkMinorToCheckAnswers(page: Page, options: MinorWalkOptions): Promise<void> {
  await signIn(page);

  const isSixteenOrSeventeen = options.age === "16-or-17";
  const steps: readonly JourneyStep[] = [
    ...minorStepsToMaritalStatus(options.secondParent),
    { path: "/minorsmaritalstatus", fill: (page) => checkRadio(page, "No") },
    { path: "/minorsdateofbirthandstatus", fill: (page) => fillMinorDateOfBirth(page, options.age) },
    ...(isSixteenOrSeventeen
      ? [
          { path: "/minorsconsentletter", fill: (page: Page) => attach(page, MINOR_CONSENT_LETTER), button: "Upload file" },
          { path: "/minorsconsentletter", expectVisible: MINOR_CONSENT_LETTER }
        ]
      : []),
    {
      path: "/ajnationality",
      fill: (page) => checkRadio(page, "British citizen"),
      expectBackLink: isSixteenOrSeventeen ? "/minorsconsentletter" : "/minorsdateofbirthandstatus"
    },
    { path: "/naturalisation", fill: (page) => checkRadio(page, "No") },
    // The minor copy names the minor; `/dateofbirth` is skipped because the minor's date is already known.
    { path: "/placeofbirth", fill: (page) => page.getByLabel("Which country was the minor born in?").selectOption({ label: "England" }) },
    { path: "/parentstatusatbirth", fill: (page) => checkRadio(page, "Yes"), expectBackLink: "/placeofbirth" },
    { path: "/citizenshipsection" },
    { path: "/onbehalfofminordeclaration", fill: (page) => page.getByRole("checkbox", { name: MINOR_DECLARATION }).check() },
    { path: MINOR_SUPPORTING_DOCUMENTS_PATH },
    { ...TAIL_STEPS[0], expectBackLink: MINOR_SUPPORTING_DOCUMENTS_PATH },
    ...TAIL_STEPS.slice(1)
  ];

  await walk(page, steps);
  await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
}

/**
 * Answer the minor journey as far as `/minorsmaritalstatus`, leaving the browser on it. The married-minor exit starts
 * there.
 */
export async function walkMinorToMaritalStatus(page: Page): Promise<void> {
  await signIn(page);
  await walk(page, minorStepsToMaritalStatus(false));
  await expect(page).toHaveURL("/minorsmaritalstatus");
}

/**
 * Check the summary shows the answers given, and that its evidence is stored, so it offers Submit.
 *
 * Asserting the names rather than every row: the row set, its order and its labels are covered over HTTP
 * by the journey lib's own check-answers tests, and repeating that here would be a slower copy of them.
 * What only a browser can show is that the answers typed 18 pages ago survived the walk. `names` are the ones to look
 * for: the adult walk's by default, `MINOR_NAMES` after a minor walk.
 *
 * Every file the walk attached was stored by the api, so the upload gate
 * (`docs/plans/completed/20261213-upload-evidence-gate.md`) has nothing to stop. Leaving the page is `payAndReturn`'s,
 * because Submit starts a payment.
 */
export async function expectReadyToSubmit(page: Page, names: readonly string[] = [NEW_FORENAMES, NEW_SURNAME, OLD_SURNAME]): Promise<void> {
  await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check your answers");
  for (const name of names) await expect(page.getByText(name, { exact: true })).toBeVisible();

  await expect(page.getByRole("heading", { level: 2, name: UNSTORED_EVIDENCE_HEADING })).toHaveCount(0);
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toBeVisible();
  await expectNoAccessibilityViolations(page, CHECK_ANSWERS_PATH);
}

/**
 * Start a payment, go to the card page and come back.
 *
 * `button` is what starts it: Submit on check your answers, or Try again on the failed page. There is no fee page:
 * GOV.UK Pay shows the amount. The mock's stand-in card page is not a page at all — it sends the browser straight
 * back to `/payment-return/{draftId}`, as GOV.UK Pay does when the citizen finishes — so whether the payment
 * succeeded is decided by the mock's scenario and read back from the api, never from the page the browser was on.
 *
 * Where this lands is the caller's assertion, because that is the thing under test: a successful payment is
 * submitted and reaches the confirmation, a failed one the retry page and an unfinished one the holding page.
 */
export async function payAndReturn(page: Page, button = "Submit"): Promise<void> {
  const returned = page.waitForResponse((response) => PAYMENT_RETURN_PATTERN.test(new URL(response.url()).pathname));

  await page.getByRole("button", { name: button, exact: true }).click();
  await returned;
}

/**
 * Choose a file on the page's one upload input. The bytes are held in memory rather than read from a fixture on disk:
 * nothing here needs a real PDF, only a file the server's MIME allowlist accepts.
 */
export function attach(page: Page, name: string): Promise<void> {
  return page.getByLabel("Upload a file", { exact: true }).setInputFiles({
    name,
    mimeType: "application/pdf",
    buffer: Buffer.from(`%PDF-1.4 mock ${name}`)
  });
}

/** The adult journey on one branch, through the first rendering of `/ajuploadsupporting`. */
function adultStepsToSupportingUpload(branch: AdultBranch): readonly JourneyStep[] {
  return [
    { path: "/journeytype", fill: (page) => checkRadio(page, "Adult") },
    ...BRANCHES[branch],
    // `/ajnewname` goes back to whichever page the branch ended on, not to its `/ajyourself` fallback.
    { ...ADULT_DETAILS_STEPS[0], expectBackLink: BRANCHES[branch].at(-1)?.path },
    ...ADULT_DETAILS_STEPS.slice(1),
    ...ADULT_CITIZENSHIP_STEPS,
    { ...SUPPORTING_UPLOAD_STEPS[0], expectBackLink: "/ajuploadsupportinginfo" }
  ];
}

function minorStepsToMaritalStatus(hasSecondParent: boolean): readonly JourneyStep[] {
  return [
    { path: "/journeytype", fill: (page) => checkRadio(page, "Minor") },
    { path: "/parentsdetails", fill: (page) => fillParentDetails(page, hasSecondParent), expectBackLink: "/journeytype" },
    ...(hasSecondParent ? [{ path: "/additionalparentdetails", fill: fillAdditionalParentDetails, expectBackLink: "/parentsdetails" }] : []),
    {
      path: "/minorsnewname",
      fill: async (page) => {
        await fill(page, "Minor's new forenames", MINOR_NAMES.newForenames);
        await fill(page, "Minor's new surname", MINOR_NAMES.newSurname);
      },
      expectBackLink: hasSecondParent ? "/additionalparentdetails" : "/parentsdetails"
    },
    {
      path: "/minorsoldname",
      fill: async (page) => {
        await fill(page, "Minor's old forenames", MINOR_NAMES.oldForenames);
        await fill(page, "Minor's old surname", MINOR_NAMES.oldSurname);
      }
    }
  ];
}

async function walk(page: Page, steps: readonly JourneyStep[]): Promise<void> {
  for (const step of steps) {
    await expect(page).toHaveURL(step.path);
    if (step.expectVisible) await expect(page.getByText(step.expectVisible)).toBeVisible();
    if (step.expectAbsent) await expect(page.getByText(step.expectAbsent)).toHaveCount(0);
    if (step.expectBackLink) await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveAttribute("href", step.expectBackLink);
    await expectNoAccessibilityViolations(page, step.path);

    await step.fill?.(page);
    await page.getByRole("button", { name: step.button ?? CONTINUE, exact: true }).click();
  }
}

async function fillParentDetails(page: Page, hasSecondParent: boolean): Promise<void> {
  await fill(page, "Forenames", MINOR_NAMES.parentForenames);
  await fill(page, "Surname", MINOR_NAMES.parentSurname);
  await fill(page, "What is your relationship to the minor?", "Mother");
  await fill(page, "Address line 1", "3 Park Road");
  await fill(page, "Town or city", "Leeds");
  await fill(page, "Postcode", "LS1 1AA");
  await fill(page, "Country", "United Kingdom");
  await checkRadio(page, hasSecondParent ? "Yes" : "No");
}

async function fillAdditionalParentDetails(page: Page): Promise<void> {
  await fill(page, "Additional parent or guardian's forenames", SECOND_PARENT_FORENAMES);
  await fill(page, "Additional parent or guardian's surname", SECOND_PARENT_SURNAME);
  await fill(page, "What is their relationship to the minor?", "Father");
}

async function fillMinorDateOfBirth(page: Page, age: MinorAge): Promise<void> {
  const yearsAgo = age === "16-or-17" ? 17 : 10;
  await fill(page, "Day", "1");
  await fill(page, "Month", "1");
  await fill(page, "Year", String(new Date().getFullYear() - yearsAgo));
}

async function fillRepresentativeDetails(page: Page): Promise<void> {
  await fill(page, "Full name", REPRESENTATIVE_NAME);
  await fill(page, "Email address", REPRESENTATIVE_EMAIL);
  await fill(page, "Address line 1", "2 Chancery Lane");
  await fill(page, "Town or city", "London");
  await fill(page, "Postcode", "WC2A 1AA");
  await fill(page, "Country", "United Kingdom");
}

function checkRadio(page: Page, name: string): Promise<void> {
  return page.getByRole("radio", { name, exact: true }).check();
}

function checkBox(page: Page, name: string): Promise<void> {
  return page.getByRole("checkbox", { name, exact: true }).check();
}

function fill(page: Page, label: string, value: string): Promise<void> {
  return page.getByLabel(label, { exact: true }).fill(value);
}

export type AdultBranch = "own-name" | "legal-rep" | "on-behalf";

type MinorAge = "under-16" | "16-or-17";

interface MinorWalkOptions {
  age: MinorAge;
  secondParent: boolean;
}

interface JourneyStep {
  path: string;
  /** Answer this page's questions. Absent on a page that only shows something. */
  fill?: (page: Page) => Promise<void>;
  /** The button that leaves the page. Continue unless the page offers something else first. */
  button?: string;
  /** Text this rendering of the page must show before anything is done to it. */
  expectVisible?: string;
  /** Text this rendering of the page must not show: a file that was removed. */
  expectAbsent?: string;
  /** Where this rendering's Back link must point. */
  expectBackLink?: string;
}
