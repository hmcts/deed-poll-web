/**
 * The check-answers summary, and the question of whether an application may be sent at all.
 *
 * Rows are built from the route the answers IMPLY, not from every answer that happens to be in the
 * session, and the difference matters. Answers are deliberately not deleted when a branch is
 * abandoned — an applicant who switches back should find their earlier answers intact, which is the
 * GOV.UK change-answer expectation — so filtering on presence alone put questions from an abandoned
 * branch on the summary. Walking `next()` from the first page reconstructs the route actually taken.
 *
 * No citizen-facing copy here: row labels, section headings and the words for an unanswered optional
 * field come in as `SummaryCopy` from the page file's `en`/`cy` objects, so the summary reads in the
 * applicant's language without the structure being written twice.
 */
import type { Answers, AnswerValue, JourneyState } from "./answer-store.js";
import { CHECK_ANSWERS_PATH, JOURNEY_START_PATH } from "./journey-paths.js";
import { ADDRESS_PARTS, type FieldDefinition, type PageDefinition, triggerHolds } from "./page-definition.js";
import { PAGES } from "./page-registry.js";
import { isOptionalPage } from "./page-validation.js";
import { type HeldFile, heldUploads, isStored } from "./uploads.js";

/** The synthetic row for the section the service derived, keyed like a field so copy can name it. */
export const CITIZENSHIP_SECTION_ROW = "citizenship_section";

const HTML_ESCAPES: Record<string, string> = { "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" };

/**
 * The summary, grouped as the captured page groups it.
 *
 * Every row carries a change link back to the page that asked the question, with `?change=1` so that
 * page returns here rather than continuing forward — `createJourneyPage` reads the marker and
 * `submitPage` honours it.
 */
export function answerGroups(state: JourneyState, copy: SummaryCopy): AnswerGroup[] {
  const groups: AnswerGroup[] = [];

  for (const page of journeyRoute(state).pages) {
    const rows = page.id === "citizenshipsection" ? derivedSectionRows(state, copy) : answeredRows(page, state, copy);
    if (rows.length === 0) continue;

    groups.push({ heading: copy.sections?.[page.id] ?? null, rows });
  }

  return groups;
}

/**
 * The answers the route actually asked for — exactly what `answerGroups` put on the summary.
 *
 * What gets SUBMITTED, rather than `state.answers` wholesale. Answers are deliberately kept when a
 * branch is abandoned, so the two differ: an applicant who answers "No" to `/naturalisation`, gives a
 * country and date of birth, then follows a change link and answers "Yes" leaves that country and date
 * in the session with no row on the summary. Sending them anyway meant the applicant signed a
 * declaration that "the details you are providing are correct" over a summary that omitted personal
 * data being filed, and a caseworker saw a date of birth the applicant had withdrawn.
 *
 * Derived from the same route walk as the summary rather than from a second rule, so the two cannot
 * drift: whatever the applicant confirmed is what leaves this service.
 */
export function onRouteAnswers(state: JourneyState): Answers {
  const answers: Answers = {};

  for (const page of journeyRoute(state).pages) {
    for (const field of page.fields) {
      // A cleared field has no summary row, so it is not sent either; payment start then clears it from the draft.
      if (field.clearedWhen && triggerHolds(page, field.clearedWhen, state.answers)) continue;
      const value = state.answers[field.name];
      if (value !== undefined) answers[field.name] = value;
    }
  }

  return answers;
}

/**
 * Is the journey complete, and if not, which page does the applicant still owe an answer to?
 *
 * Asked because changing an earlier answer can INSERT a page: an applicant who goes back and says they
 * do hold a certificate of naturalisation skips three questions, and one who reverses that adds them.
 * The summary truncates correctly at the gap on its own, but a Submit button rendered regardless would
 * invite sending an application the summary itself shows to be incomplete.
 */
export function journeyStatus(state: JourneyState): JourneyStatus {
  const { firstUnanswered } = journeyRoute(state);
  return { complete: firstUnanswered === null, nextPage: firstUnanswered };
}

/**
 * The files held for the upload pages the route actually reaches, keyed by field.
 *
 * Held files are kept when a branch is abandoned, as answers are. The return route cannot see the route (the
 * answers are not on the session there), so it refuses any unstored file it holds; dropping off-route files
 * before payment keeps that check from refusing an application check-answers let the citizen pay for.
 */
export function onRouteUploads(state: JourneyState): Record<string, HeldFile[]> {
  const uploads: Record<string, HeldFile[]> = {};

  for (const page of journeyRoute(state).pages) {
    for (const field of page.fields) {
      if (field.type === "multiupload" && state.uploads?.[field.name]) uploads[field.name] = state.uploads[field.name];
    }
  }

  return uploads;
}

/**
 * Why this application may not be submitted, or null when it may be.
 *
 * The citizenship check is not a duplicate of completeness: `/citizenshipsection` has no fields, so
 * the route walk passes straight through it and a deep link to `/check-answers` could otherwise submit
 * an application with no section recorded at all — the integrity invariant I-1 exists for that case.
 *
 * A section of `null` is NOT a blocker. An applicant who answers "I don't know" gets an undetermined
 * section with the provenance to say so, and NAT-6 requires that to continue to submission: what is
 * refused is a record where the question was never resolved either way.
 */
export function submissionBlocker(state: JourneyState): SubmissionBlocker | null {
  const { firstUnanswered } = journeyRoute(state);
  if (firstUnanswered !== null) return { kind: "incomplete", page: firstUnanswered };
  if (!state.citizenship) return { kind: "no-citizenship-section", page: "/citizenshipsection" };

  const unstored = unstoredEvidencePage(state);
  if (unstored !== null) return { kind: "unstored-evidence", page: unstored };

  return null;
}

/**
 * The first upload page on the current route holding a file the api has not stored, or null.
 *
 * Uploaded bytes are discarded today, so a paid application could otherwise be filed with none of the
 * evidence the applicant was told a caseworker would check. Off-route uploads are ignored for the same
 * reason `onRouteAnswers` ignores off-route answers: they are not part of what is sent.
 */
export function unstoredEvidencePage(state: JourneyState): string | null {
  for (const page of journeyRoute(state).pages) {
    const uploadFields = page.fields.filter((field) => field.type === "multiupload");
    if (uploadFields.some((field) => heldUploads(state, field.name).some((file) => !isStored(file)))) return page.path;
  }

  return null;
}

/**
 * The pages the current answers route through, and the first one still unanswered.
 *
 * Stops at the first page with required fields and no answer: nothing beyond it has been reached, so
 * nothing beyond it belongs on the summary. A page with no fields is passed through and still pushed —
 * `/citizenshipsection` contributes the derived-section row, and the content pages contribute nothing
 * but cost nothing either.
 */
function journeyRoute(state: JourneyState): { pages: PageDefinition[]; firstUnanswered: string | null } {
  const byPath = new Map(PAGES.map((page) => [page.path, page]));
  const pages: PageDefinition[] = [];
  const seen = new Set<string>();

  let path: string | undefined = JOURNEY_START_PATH;
  while (path && !seen.has(path)) {
    seen.add(path);
    if (path === CHECK_ANSWERS_PATH) return { pages, firstUnanswered: null };

    const page = byPath.get(path);
    // A page the registry does not hold. The one such destination a route can reach is the married-minor exit,
    // `/apply-as-an-adult`, and a journey there is deliberately incomplete: it must never reach payment. Anything
    // else is a definition fault, and guessing past it would offer submission on a route nobody can verify.
    if (!page) return { pages, firstUnanswered: path };

    if (page.fields.length > 0 && !isAnswered(page, state)) return { pages, firstUnanswered: page.path };

    pages.push(page);
    path = page.next(state.answers);
  }

  // Fell out of the loop, so `next()` cycled. Incomplete for the same reason as an unknown page.
  return { pages, firstUnanswered: path ?? null };
}

/**
 * Has this page been answered?
 *
 * An upload page is answered when it HOLDS A FILE, which lives in `state.uploads` rather than in
 * `state.answers` — files accumulate across requests where every other answer replaces its
 * predecessor. Reading only `answers` leaves every upload page permanently unanswered, which reads as
 * "you still have questions to answer" to an applicant who has answered all of them.
 *
 * A page whose fields are all optional is answered once visited, so an upload the citizen chose to skip does not stop
 * the route short of check your answers.
 */
function isAnswered(page: PageDefinition, state: JourneyState): boolean {
  // A page that requires nothing has no value to prove it was answered; continuing past it is the answer.
  if (isOptionalPage(page, state.answers) && state.visited.includes(page.path)) return true;
  // A page always saves its required answers together, so one missing means the page was not answered, whatever else
  // the draft holds: a leftover explanation must not stand in for the question it explains.
  if (page.fields.some((field) => field.required && field.type !== "multiupload" && state.answers[field.name] === undefined)) return false;
  return page.fields.some((field) => (field.type === "multiupload" ? heldUploads(state, field.name).length > 0 : state.answers[field.name] !== undefined));
}

/**
 * One row per field the page asked, whether or not it was answered.
 *
 * An unanswered optional field gets a row reading "Not provided" rather than being left off, which is
 * both what the captured summary does and what this service in particular needs: a deed poll records
 * an exact new name, so "I deliberately left the middle names blank" is an answer worth confirming,
 * not an absence worth hiding.
 */
function answeredRows(page: PageDefinition, state: JourneyState, copy: SummaryCopy): SummaryRow[] {
  // A field the answers cleared is not part of the application, so it has no row: "Not provided" would read as a gap.
  const shown = page.fields.filter((field) => !(field.clearedWhen && triggerHolds(page, field.clearedWhen, state.answers)));
  return shown.map((field) => {
    const value = field.type === "multiupload" ? filenames(state, field.name) : state.answers[field.name];
    return row(copy, field.name, formatValue(field, value, copy), page.path);
  });
}

/**
 * The section the service worked out, on the page the applicant confirms.
 *
 * It is part of what will be recorded, so leaving it off would mean asking someone to confirm an
 * application whose citizenship claim they cannot see (NAT-2). The change link goes to the first
 * citizenship question rather than to the page that displays the result, because that is where an
 * answer can actually be altered.
 */
function derivedSectionRows(state: JourneyState, copy: SummaryCopy): SummaryRow[] {
  if (!state.citizenship) return [];

  return [row(copy, CITIZENSHIP_SECTION_ROW, state.citizenship.section ?? copy.undeterminedSection, "/naturalisation")];
}

function row(copy: SummaryCopy, name: string, value: string | string[], path: string): SummaryRow {
  const label = copy.rows[name] ?? name;

  return {
    key: { text: label },
    // A list is one entry per line, which needs `html`; each entry is escaped, so nothing in it becomes markup.
    value: Array.isArray(value) ? { html: value.map(escapeHtml).join("<br>") } : { text: value },
    actions: {
      items: [
        {
          // `?change=1` is a marker, not a destination: the page reads it and returns to the summary
          // from the constant, so nothing an applicant can edit decides where they are sent.
          href: `${path}?change=1`,
          text: copy.change,
          // GOV.UK requires the hidden text to name what is being changed, so a screen-reader user
          // hearing a column of "Change" links can tell them apart. Built by the copy rather than by
          // concatenation here, because Welsh does not put the label in the same place English does.
          visuallyHiddenText: copy.changeVisuallyHidden(label)
        }
      ]
    }
  };
}

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, (character) => HTML_ESCAPES[character] ?? character);
}

/** The names of the files held for an upload field, or undefined when it holds none. */
function filenames(state: JourneyState, field: string): string[] | undefined {
  const names = heldUploads(state, field).map((file) => file.name);
  return names.length ? names : undefined;
}

function formatValue(field: FieldDefinition, value: AnswerValue | undefined, copy: SummaryCopy): string | string[] {
  if (value === undefined) return copy.notProvided;

  // A field whose values are codes reads as the text the citizen ticked, one per line, never as the codes.
  const valueText = copy.values?.[field.name];
  if (valueText && (typeof value === "string" || Array.isArray(value))) {
    return (Array.isArray(value) ? value : [value]).map((code) => valueText[code] ?? code);
  }

  // A ticked declaration reads better as "Confirmed" than as the legal sentence repeated back at
  // someone who has just agreed to it. Decided by the field having ONE option rather than by the value
  // being an array: a single ticked box posts a bare string, so a check for an array reported the
  // declaration as the sentence in the browser while passing a test that stored a list.
  if (field.type === "checkboxes" && field.options?.length === 1) return copy.confirmed;

  if (Array.isArray(value)) return value.join(", ");

  if (typeof value === "object") {
    // Joined with commas rather than rendered as the captured page's `<br>`-separated lines. Multi-line
    // would mean the summary carrying `html` instead of `text`, and the parts of an address are the
    // applicant's own free text — a comma is not worth an HTML-injection surface inside a lib.
    if (field.type === "address")
      return orderedParts(
        value,
        ADDRESS_PARTS.map((part) => part.key)
      ).join(", ");
    if (field.type === "date") return formatDate(value, copy);

    return Object.values(value).join(", ");
  }

  return value;
}

/** A composite's values in the order the pattern renders them, skipping the parts left blank. */
function orderedParts(parts: Record<string, string>, keys: readonly string[]): string[] {
  return keys.map((key) => (parts[key] ?? "").trim()).filter((value) => value !== "");
}

/**
 * A date as "3 May 1990", using the copy's month names.
 *
 * Assembled from `copy.months` rather than through `toLocaleDateString`, so a Welsh applicant reads a
 * Welsh month without the server needing an ICU locale installed — the same reason
 * `/citizenshipsection` carries a month list.
 */
function formatDate(parts: Record<string, string>, copy: SummaryCopy): string {
  const day = Number(parts.day);
  const month = Number(parts.month);
  const year = parts.year ?? "";
  const name = copy.months[month - 1];

  // Anything the date validator would have rejected is shown back as typed rather than guessed at.
  if (!Number.isInteger(day) || !name || year === "") return orderedParts(parts, ["day", "month", "year"]).join(" ");

  return `${day} ${name} ${year}`;
}

/** Everything the summary needs from a page's locale copy. */
export interface SummaryCopy {
  /** Row label per field name, plus `CITIZENSHIP_SECTION_ROW` for the derived section. */
  rows: Record<string, string>;
  /** The text shown for each value of a field whose values are codes, per field name. Such a field is listed one per line. */
  values?: Record<string, Record<string, string>>;
  /** Section headings per page id. A page with no entry contributes rows under no heading. */
  sections?: Record<string, string>;
  change: string;
  /** The change link's visually hidden text, naming the row it belongs to. */
  changeVisuallyHidden: (label: string) => string;
  notProvided: string;
  /** What a ticked declaration reads as. */
  confirmed: string;
  /** What an undetermined citizenship section reads as. */
  undeterminedSection: string;
  /** Month names, January first. */
  months: string[];
}

/** One row of a GOV.UK summary list, in the shape `govukSummaryList` expects. */
export interface SummaryRow {
  key: { text: string };
  /** `html` only for a list, whose entries are escaped before they are joined. */
  value: { text?: string; html?: string };
  actions: { items: { href: string; text: string; visuallyHiddenText: string }[] };
}

export interface AnswerGroup {
  /** `<h2>` above this group, or null when its rows appear under no heading — as the spec has it. */
  heading: string | null;
  rows: SummaryRow[];
}

export interface JourneyStatus {
  complete: boolean;
  /** The page the applicant still owes an answer to, or null when there is none. */
  nextPage: string | null;
}

export interface SubmissionBlocker {
  kind: "incomplete" | "no-citizenship-section" | "unstored-evidence";
  /** Where to send the applicant to clear the blocker. */
  page: string;
}
