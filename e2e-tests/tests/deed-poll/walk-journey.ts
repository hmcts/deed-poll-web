/**
 * Walking the adult journey, as one applicant's answers, on any of its three branches.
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

/** The check-answers blocker for a journey holding uploaded evidence the api has not stored. */
const UNSTORED_EVIDENCE_ERROR =
  "This service cannot receive documents online yet. Your application has not been sent and no payment has been taken. Contact us to find out how to apply.";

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
      fill: (page) =>
        page.getByLabel("Upload a file", { exact: true }).setInputFiles({
          name: "consent-letter.pdf",
          mimeType: "application/pdf",
          buffer: Buffer.from("%PDF-1.4 mock consent letter")
        }),
      button: "Upload file",
      expectBackLink: "/ajyourself"
    },
    { path: "/consentlettertolodgeonbehalfofanadult", expectVisible: "consent-letter.pdf" },
    // The fallback back link is `/ajyourself`; on this branch the visited trail has to win over it.
    { path: "/legalrepresentative", fill: fillRepresentativeDetails, expectBackLink: "/consentlettertolodgeonbehalfofanadult" }
  ]
};

/**
 * The adult path after the branch, page by page, in the order the journey serves them.
 *
 * `/britishcitizen` is absent because it is the other limb of the branch this date of birth takes:
 * someone born in the UK in 1990 is asked about their parents' status instead. Both limbs are covered by
 * the journey lib's own tests; a second walk here would be a second journey, which
 * `.claude/rules/testing.md` says not to write.
 */
const SHARED_STEPS: readonly JourneyStep[] = [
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
  { path: "/ajcurrentstatus", fill: (page) => checkRadio(page, "Single, never married and never registered in a civil partnership") },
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
  { path: "/ajuploadsupportinginfo" },
  {
    path: "/ajuploadsupporting",
    // Attaching a file is its own round-trip, which is what makes the affordance work without
    // JavaScript. The bytes are held in memory rather than read from a fixture on disk: nothing about
    // this test needs a real PDF, only a file the server's MIME allowlist accepts.
    fill: (page) =>
      page.getByLabel("Upload a file", { exact: true }).setInputFiles({
        name: "proof-of-citizenship.pdf",
        mimeType: "application/pdf",
        buffer: Buffer.from("%PDF-1.4 mock supporting document")
      }),
    button: "Upload file"
  },
  // The same page again, now listing the attached file — a second rendering, so a second accessibility
  // assertion — and this time Continue moves the journey on.
  { path: "/ajuploadsupporting", expectVisible: "proof-of-citizenship.pdf" },
  { path: "/ajconsent", fill: (page) => page.getByRole("checkbox", { name: DECLARATION }).check() },
  { path: "/submittersemailaddress", fill: (page) => fill(page, "Email address", CORRESPONDENCE_EMAIL) },
  { path: "/contacttelephonenumber", fill: (page) => fill(page, "Contact number", "07700 900123") }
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

  const steps: readonly JourneyStep[] = [
    { path: "/journeytype", fill: (page) => checkRadio(page, "Adult") },
    ...BRANCHES[branch],
    // `/ajnewname` goes back to whichever page the branch ended on, not to its `/ajyourself` fallback.
    { ...SHARED_STEPS[0], expectBackLink: BRANCHES[branch].at(-1)?.path },
    ...SHARED_STEPS.slice(1)
  ];

  for (const step of steps) {
    await expect(page).toHaveURL(step.path);
    if (step.expectVisible) await expect(page.getByText(step.expectVisible)).toBeVisible();
    if (step.expectBackLink) await expect(page.getByRole("link", { name: "Back", exact: true })).toHaveAttribute("href", step.expectBackLink);
    await expectNoAccessibilityViolations(page, step.path);

    await step.fill?.(page);
    await page.getByRole("button", { name: step.button ?? CONTINUE, exact: true }).click();
  }

  await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
}

/**
 * Check the summary shows the answers given, and that it offers no way to pay.
 *
 * Asserting the names rather than every row: the row set, its order and its labels are covered over HTTP
 * by the journey lib's own check-answers tests, and repeating that here would be a slower copy of them.
 * What only a browser can show is that the answers typed 18 pages ago survived the walk.
 *
 * The walk attaches a file, and nothing stores uploaded evidence yet, so the journey stops here: no Submit, and so no
 * payment (`docs/plans/20261213-upload-evidence-gate.md`). When real uploads exist, the payment walks this replaced
 * come back from git history.
 */
export async function expectStoppedAtCheckAnswers(page: Page): Promise<void> {
  await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check your answers");
  await expect(page.getByText(NEW_FORENAMES, { exact: true })).toBeVisible();
  await expect(page.getByText(NEW_SURNAME, { exact: true })).toBeVisible();
  await expect(page.getByText(OLD_SURNAME, { exact: true })).toBeVisible();

  await expect(page.getByRole("heading", { level: 2, name: "You cannot send this application online yet" })).toBeVisible();
  await expect(page.locator(".govuk-error-summary").getByText(UNSTORED_EVIDENCE_ERROR)).toBeVisible();
  await expect(page.getByRole("button", { name: "Submit", exact: true })).toHaveCount(0);
  await expectNoAccessibilityViolations(page, CHECK_ANSWERS_PATH);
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

function fill(page: Page, label: string, value: string): Promise<void> {
  return page.getByLabel(label, { exact: true }).fill(value);
}

export type AdultBranch = "own-name" | "legal-rep" | "on-behalf";

interface JourneyStep {
  path: string;
  /** Answer this page's questions. Absent on a page that only shows something. */
  fill?: (page: Page) => Promise<void>;
  /** The button that leaves the page. Continue unless the page offers something else first. */
  button?: string;
  /** Text this rendering of the page must show before anything is done to it. */
  expectVisible?: string;
  /** Where this rendering's Back link must point. */
  expectBackLink?: string;
}
