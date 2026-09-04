/**
 * Builds the check-answers summary from the journey's answers.
 *
 * Rows are derived from the pages the applicant actually VISITED, in registry order, so the
 * summary reflects the route they took: an adult own-name application shows no
 * representative details, and a minor application shows the parent's.
 *
 * Row labels come from the field's own label/legend, with one exception. The captured service
 * shows two rows both labelled "Declaration" on a minor application (spec defect D9) and two
 * both labelled "Email address" on the legal-rep branch (D10) — indistinguishable to someone
 * reviewing their answers. LABEL_OVERRIDES disambiguates those.
 */
import { PAGES } from './page-registry';
import { ADDRESS_PARTS, FieldDefinition, PageDefinition } from './page-definition';
import { AnswerValue, getUploads, JourneyState } from './journey-session';

export interface SummaryRow {
  key: { text: string };
  value: { text: string } | { html: string };
  actions?: {
    items: { href: string; text: string; visuallyHiddenText: string }[];
  };
}

export interface AnswerGroup {
  heading: string | null;
  rows: SummaryRow[];
}

/**
 * Labels that must not be taken from the field, because the spec's own wording is ambiguous
 * once several pages contribute rows to one summary.
 */
const LABEL_OVERRIDES: Record<string, string> = {
  // D9 — two declarations on a minor application.
  onbehalfofminordeclaration_checkboxes_1: 'Declaration on behalf of the minor',
  ajconsent_checkboxes_1: 'Declaration that the information is true',
  // D10 — two emails on the legal-rep and on-behalf branches.
  legalrepresentative_email_1: 'Your email address',
  submittersemailaddress_email_1: 'Email address for correspondence',
};

/** Human-readable rendering of one stored answer. */
function formatValue(field: FieldDefinition, value: AnswerValue | undefined): string {
  if (value === undefined) return 'Not provided';

  if (Array.isArray(value)) {
    // Checkboxes and uploads. A ticked declaration reads better as "Confirmed" than as the
    // full legal sentence repeated back.
    if (field.type === 'checkboxes') return 'Confirmed';
    return value.join(', ');
  }

  if (typeof value === 'object') {
    if (field.type === 'address') {
      // Render in postal order, skipping blanks, so an address reads as an address.
      return ADDRESS_PARTS.map((p) => value[p.key])
        .filter((v): v is string => Boolean(v && v.trim()))
        .join(', ');
    }
    if (field.type === 'date') {
      const { day, month, year } = value;
      if (!day || !month || !year) return 'Not provided';
      const d = new Date(Number(year), Number(month) - 1, Number(day));
      if (Number.isNaN(d.getTime())) return `${day} ${month} ${year}`;
      return d.toLocaleDateString('en-GB', {
        day: 'numeric',
        month: 'long',
        year: 'numeric',
      });
    }
    return Object.values(value).join(', ');
  }

  return value;
}

/**
 * Names of the files held for an upload field, or undefined when none are.
 *
 * Returned as a string array so formatValue() renders it the same way it renders any other
 * multi-value answer. `undefined` rather than an empty array, because an empty array is truthy
 * and would render as an empty cell — a row that looks answered and says nothing. In practice an
 * empty upload page is not on the summary at all: walkRoute() stops there, and the applicant is
 * pointed at it by the inset instead.
 */
function filenamesOrUndefined(
  state: JourneyState,
  field: string,
): string[] | undefined {
  const names = getUploads(state, field).map((f) => f.originalName);
  return names.length ? names : undefined;
}

function labelFor(field: FieldDefinition): string {
  return (
    LABEL_OVERRIDES[field.name] ??
    field.label ??
    field.legend ??
    field.name
  );
}

/**
 * Pages whose answers appear on the summary.
 *
 * Filtered by the CURRENT route, not merely by which answers exist. Answers persist in the
 * session when an applicant changes an earlier routing answer, so filtering on presence alone
 * showed abandoned-branch questions: answering Adult → "changing my own name", then going back
 * and switching to Minor, left "Are you applying to change your own name?" on the summary — a
 * question the minor journey never asks. Found in adversarial review of Phase 1.
 *
 * Walking `next()` from the start reconstructs the route the answers imply, so the summary
 * always matches the journey actually taken. Answers are deliberately NOT deleted when a
 * branch is abandoned: an applicant who switches back should find their earlier answers
 * intact, which is the GOV.UK "change answer" expectation.
 */
function walkRoute(state: JourneyState): {
  pages: PageDefinition[];
  /** First page on the route with no answer yet, or null when the journey is complete. */
  firstUnanswered: string | null;
} {
  const bySlug = new Map(PAGES.map((p) => [p.slug, p]));
  const route: PageDefinition[] = [];
  const seen = new Set<string>();

  let slug: string | undefined = '/journeytype';
  while (slug && !seen.has(slug)) {
    seen.add(slug);
    const page = bySlug.get(slug);
    if (!page) break;
    // Reaching check-answers means every page on the route has been answered.
    if (page.slug === '/check-answers') return { pages: route, firstUnanswered: null };

    // Stop where the applicant stopped: a page with required fields and no answers has not
    // been reached yet, so nothing beyond it belongs on the summary.
    //
    // An upload page is answered when it HOLDS A FILE, which lives in state.uploads, not in
    // state.answers (see journey-session.ts: uploads accumulate across requests where every
    // other answer replaces its predecessor). Checking only `answers` left every upload page
    // permanently unanswered — invisible while `complete` merely chose between two blocks of
    // copy, but once Phase 3 gated submission on it, an applicant who had filled in everything
    // was told "you still have questions to answer" and had no way to submit at all.
    const answered = page.fields.some((f) =>
      f.type === 'multiupload'
        ? getUploads(state, f.name).length > 0
        : state.answers[f.name] !== undefined,
    );
    if (page.fields.length > 0 && !answered) {
      return { pages: route, firstUnanswered: page.slug };
    }

    if (answered) route.push(page);
    slug = page.next(state.answers);
  }

  // Fell out of the loop: a cycle, or a page whose next() is unknown. Treat as incomplete
  // rather than assuming completeness — offering submission on a route we cannot verify is
  // the more dangerous default.
  return { pages: route, firstUnanswered: slug ?? null };
}

function answeredPages(state: JourneyState): PageDefinition[] {
  return walkRoute(state).pages;
}

/**
 * Is the journey complete enough to submit?
 *
 * Changing an earlier answer can INSERT a page: flipping "is the minor aged 16 or 17?" from No
 * to Yes adds `/minorsconsentletter`, which has no answer yet. The route-walk correctly
 * truncates the summary there, but the Submit button was still rendered — so an applicant saw
 * a summary missing a required page and an invitation to send it. Found in adversarial review
 * of Phase 1.
 *
 * Latent while submission is unimplemented (POST /check-answers re-renders), which is exactly
 * why it is fixed now: once Phase 3 wires up a real write, an unconditional button submits an
 * incomplete application.
 */
export function journeyStatus(state: JourneyState): {
  complete: boolean;
  nextPage: string | null;
} {
  const { firstUnanswered } = walkRoute(state);
  return { complete: firstUnanswered === null, nextPage: firstUnanswered };
}

export function buildAnswerGroups(state: JourneyState): AnswerGroup[] {
  const groups: AnswerGroup[] = [];

  for (const page of answeredPages(state)) {
    const rows: SummaryRow[] = [];

    for (const field of page.fields) {
      // An upload field's value is the FILENAMES it holds, from state.uploads. Reading
      // state.answers rendered "Not provided" while files were attached, which told the
      // applicant their evidence was missing on the very page whose purpose is confirming what
      // they are about to send — and invited them to upload it a second time.
      const value =
        field.type === 'multiupload'
          ? filenamesOrUndefined(state, field.name)
          : state.answers[field.name];
      // Skip untouched optional fields rather than listing them as "Not provided" — a
      // summary padded with absent optional answers is harder to review.
      if (value === undefined && !field.required) continue;

      rows.push({
        key: { text: labelFor(field) },
        value: { text: formatValue(field, value) },
        actions: {
          items: [
            {
              href: page.slug,
              text: 'Change',
              // GOV.UK requires the visually hidden text to name WHAT is being changed, so
              // a screen-reader user hearing a list of "Change" links can tell them apart.
              visuallyHiddenText: labelFor(field).toLowerCase(),
            },
          ],
        },
      });
    }

    if (rows.length > 0) {
      groups.push({
        // Multi-question pages get their title as a group heading; single-question pages do
        // not, since the row label already carries the question.
        heading: page.pageType === 'multiplequestions' ? page.title : null,
        rows,
      });
    }
  }

  return groups;
}
