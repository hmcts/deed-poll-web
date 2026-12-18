/**
 * The three operations a page file needs: render me, take my answers, tell me where back goes.
 *
 * Written and tested once here so each of the journey's pages stays a thin file — its route, its
 * copy and its template — with no validation or branching logic of its own.
 */
import type { Session } from "express-session";
import { type Answers, applyAnswers, getJourney, type JourneyState, markVisited, readPostedAnswers, takeReturnTo } from "./answer-store.js";
import { refreshCitizenshipRecord } from "./citizenship-derivation.js";
import { JOURNEY_START_PATH } from "./journey-paths.js";
import { dropClearedFields, fieldNames, listCheckboxes, narrowComposites, type PageDefinition } from "./page-definition.js";
import { pageForPath } from "./page-registry.js";
import { type ErrorEntry, type ErrorMessage, validatePage } from "./page-validation.js";
import { heldUploadCounts } from "./uploads.js";

/**
 * The view model for a GET of this page.
 *
 * Records the visit as a side effect, which is what builds the trail `getPreviousPage` reads. Done
 * here rather than in each page file so a new page cannot forget and silently lose its back link.
 */
export function getPageData(page: PageDefinition, session: Session): PageViewModel {
  const state = getJourney(session);
  markVisited(state, page.path);

  return {
    page,
    values: answersForPage(page, state),
    backLink: getPreviousPage(page, session),
    errors: [],
    fieldErrors: {}
  };
}

/**
 * Validate a posted page, store its answers and resolve where to go next.
 *
 * Nothing is stored unless the whole page validates, so a rejected submission leaves the applicant's
 * previous answers exactly as they were.
 */
export function submitPage(page: PageDefinition, session: Session, body: Record<string, unknown> | undefined): SubmitResult {
  const state = getJourney(session);
  // An upload field's answer is the files held in `state.uploads`, never a posted value: read it from the body
  // and a crafted POST stores arbitrary text under it, which the draft save then sends to deed-poll-api.
  const names = page.fields.filter((field) => field.type !== "multiupload").map((field) => field.name);
  // Narrowed before anything reads it, so the value that is validated is the value that is stored.
  const narrowed = listCheckboxes(page, narrowComposites(page, readPostedAnswers(body, names)));

  // Validate against what the submission WILL store: every other page's answers, plus this page's
  // fields taken only from the POST. Merging over the stored answers instead would let a cleared
  // required field pass — `readPostedAnswers` drops empties, so the old value would still be in
  // view — and then `applyAnswers` would delete it, storing an empty required answer.
  const others: Answers = { ...state.answers };
  for (const name of names) delete others[name];
  // A field the answers clear is dropped here, so it is neither validated nor stored, and the draft save sends `null`.
  const proposed = dropClearedFields(page, { ...others, ...narrowed });
  const posted: Answers = Object.fromEntries(Object.entries(narrowed).filter(([name]) => proposed[name] !== undefined));

  // Held files are state, not a posted answer: pressing Continue on an upload page with ten files
  // already attached posts no file at all, and without the counts every one of them would be
  // reported missing.
  const result = validatePage(page, proposed, heldUploadCounts(state));
  if (!result.valid) {
    return {
      valid: false,
      page,
      // What was typed, including a field the answers would clear: the citizen who unticks "None" to fix the
      // pair should not have to retype the explanation. Clearing happens only once the page validates.
      values: narrowed,
      backLink: getPreviousPage(page, session),
      errors: result.errors,
      fieldErrors: result.fieldErrors
    };
  }

  applyAnswers(state, posted, names);
  markVisited(state, page.path);

  // Done here because this is the ONE place answers change: a citizenship question edited through a
  // check-answers change link returns straight to the summary, so nothing else would notice that the
  // recorded section no longer follows from the answers it names.
  refreshCitizenshipRecord(state);

  // An applicant who arrived from a check-answers change link goes back to the summary rather than
  // forward, which is what makes a change a change rather than a restart. Consumed here, so it applies
  // to this submission only.
  return { valid: true, next: takeReturnTo(state) ?? page.next(state.answers) };
}

/**
 * Where this page's back link should point.
 *
 * The page before this one on the route the CURRENT answers take, when the applicant has been there,
 * because the journey branches: `/ajnewname` follows `/ajyourself` on the own-name route and
 * `/legalrepresentative` on the other two. The visited trail alone records first visits, so it went
 * stale when a branch changed: an applicant who finished the legal-representative branch and then
 * chose "on behalf" was sent from `/legalrepresentative` back past the consent letter to `/ajyourself`.
 *
 * The trail is the fallback, and `backLink` on the definition after it, for a deep link and for the
 * first page of the service, whose back link leaves for GOV.UK guidance.
 */
export function getPreviousPage(page: PageDefinition, session: Session): string | null {
  const state = getJourney(session);
  // Following a change link, Back belongs to the summary too: the applicant came from there and
  // expects to be able to abandon the edit and go back to it.
  if (state.returnTo) return state.returnTo;

  const trail = state.visited;
  const routed = routePredecessor(page.path, state);
  if (routed !== undefined && trail.includes(routed)) return routed;

  const index = trail.indexOf(page.path);
  let previous: string | undefined;
  if (index > 0) previous = trail[index - 1];
  else if (index === -1) previous = trail.at(-1);

  return previous ?? page.backLink;
}

/**
 * The page just before `path` on the route the answers take from the start, or undefined when the
 * route does not reach it (a deep link, or a page on an abandoned branch).
 *
 * Walks through unanswered pages too, since each `next` still names a branch; the caller accepts the
 * result only if the applicant has visited it.
 */
function routePredecessor(path: string, state: JourneyState): string | undefined {
  const seen = new Set<string>();
  let previous: string | undefined;
  let current: string | undefined = JOURNEY_START_PATH;

  while (current !== undefined && !seen.has(current)) {
    if (current === path) return previous;
    seen.add(current);
    const page = pageForPath(current);
    if (!page) return undefined;
    previous = current;
    current = page.next(state.answers);
  }
  return undefined;
}

/** The stored answers for this page's fields only, for re-rendering the form. */
function answersForPage(page: PageDefinition, state: JourneyState): Answers {
  const values: Answers = {};
  for (const name of fieldNames(page)) {
    const value = state.answers[name];
    if (value !== undefined) values[name] = value;
  }
  return values;
}

export interface PageViewModel {
  page: PageDefinition;
  /** Current answers for this page's fields, keyed by spec field name. */
  values: Answers;
  backLink: string | null;
  /** Error-summary entries, in the fields' order on the page. Empty on a GET. */
  errors: ErrorEntry[];
  /** Per-field messages for the GOV.UK component `errorMessage` parameters. */
  fieldErrors: Record<string, ErrorMessage>;
}

export type SubmitResult = { valid: true; next: string } | ({ valid: false } & PageViewModel);
