/**
 * Walking the adult own-name journey, as one applicant's answers.
 *
 * Both journey specs need the same 18 pages answered before they reach the part they are actually about,
 * so the walk is here rather than copied into each. Every step is asserted on the way through — the URL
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

/** The fee page, which is where a successful submission lands. */
export const FEE_PATH = "/pay";

export const CHECK_ANSWERS_PATH = "/check-answers";

/** A `KBDP{year}-{serial}` reference, allocated by the API and never built in this repo. */
export const REFERENCE_PATTERN = /^KBDP\d{4}-\d+$/;

const NEW_FORENAMES = "Alex";
const NEW_SURNAME = "Rivers";
const OLD_FORENAMES = "Alexander";
const OLD_MIDDLE_NAMES = "John";
const OLD_SURNAME = "Smith";
const CORRESPONDENCE_EMAIL = "alex.rivers@example.com";

/**
 * The declaration on `/ajconsent`, verbatim.
 *
 * Spelled out rather than located as "the only checkbox on the page": it is the text the applicant is
 * agreeing to on a legal name-change record, and a test that ticks whatever box it finds would keep
 * passing if the wording were replaced.
 */
const DECLARATION = "By ticking this box, I declare that all the information provided is true and documents provided are genuine";

/**
 * The adult own-name path, page by page, in the order the journey serves them.
 *
 * `/britishcitizen` is absent because it is the other limb of the branch this date of birth takes:
 * someone born in the UK in 1990 is asked about their parents' status instead. Both limbs are covered by
 * the journey lib's own tests; a second walk here would be a second journey, which
 * `.claude/rules/testing.md` says not to write.
 */
const STEPS: readonly JourneyStep[] = [
  { path: "/journeytype", fill: (page) => checkRadio(page, "Adult") },
  { path: "/ajyourself", fill: (page) => checkRadio(page, "Yes, I am changing my own name") },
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
 * Answer every question of the adult own-name journey, leaving the browser on the summary.
 *
 * Starts with its own navigation rather than assuming where the caller left the browser, so a spec that
 * checked something on the entry page first does not have to put the URL back.
 */
export async function walkToCheckAnswers(page: Page): Promise<void> {
  // Every journey page needs a signed-in citizen, and signing in lands on the first question.
  await signIn(page);

  for (const step of STEPS) {
    await expect(page).toHaveURL(step.path);
    if (step.expectVisible) await expect(page.getByText(step.expectVisible)).toBeVisible();
    await expectNoAccessibilityViolations(page, step.path);

    await step.fill?.(page);
    await page.getByRole("button", { name: step.button ?? CONTINUE, exact: true }).click();
  }

  await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
}

/**
 * Check the summary shows the answers given, then send the application.
 *
 * Asserting the names rather than every row: the row set, its order and its labels are covered over HTTP
 * by the journey lib's own check-answers tests, and repeating that here would be a slower copy of them.
 * What only a browser can show is that the answers typed 18 pages ago survived the walk.
 */
export async function submitFromCheckAnswers(page: Page): Promise<void> {
  await expect(page).toHaveURL(CHECK_ANSWERS_PATH);
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Check your answers");
  await expect(page.getByText(NEW_FORENAMES, { exact: true })).toBeVisible();
  await expect(page.getByText(NEW_SURNAME, { exact: true })).toBeVisible();
  await expect(page.getByText(OLD_SURNAME, { exact: true })).toBeVisible();
  await expectNoAccessibilityViolations(page, CHECK_ANSWERS_PATH);

  await page.getByRole("button", { name: "Submit", exact: true }).click();
  await expect(page).toHaveURL(FEE_PATH);
}

/**
 * Pay the fee: leave for the card page and come back.
 *
 * The mock's stand-in card page is not this service's, so it is not held to its accessibility bar — and
 * it is deliberately dumb. Whether the payment succeeded is decided by the mock's scenario and read back
 * from `GET /applications/{id}/payment`, never from the page the browser was on.
 *
 * Where this lands is the caller's assertion, because that is the thing under test: a successful payment
 * reaches the confirmation and a failed one the retry page.
 */
export async function payAndReturn(page: Page): Promise<void> {
  await expect(page).toHaveURL(FEE_PATH);
  await expect(page.getByText("The fee for this application is")).toBeVisible();
  await expectNoAccessibilityViolations(page, FEE_PATH);

  await page.getByRole("button", { name: "Continue to payment", exact: true }).click();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("Mock card payment");

  // The card page's own link, so the return URL under test is the one the API was given rather than one
  // this spec composed — there is nothing in it to compose.
  await page.getByRole("link", { name: "Continue", exact: true }).click();
}

function checkRadio(page: Page, name: string): Promise<void> {
  return page.getByRole("radio", { name, exact: true }).check();
}

function fill(page: Page, label: string, value: string): Promise<void> {
  return page.getByLabel(label, { exact: true }).fill(value);
}

interface JourneyStep {
  path: string;
  /** Answer this page's questions. Absent on a page that only shows something. */
  fill?: (page: Page) => Promise<void>;
  /** The button that leaves the page. Continue unless the page offers something else first. */
  button?: string;
  /** Text this rendering of the page must show before anything is done to it. */
  expectVisible?: string;
}
