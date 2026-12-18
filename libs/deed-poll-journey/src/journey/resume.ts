/**
 * Where a citizen who comes back to a saved application should land: the first page on the route their answers
 * describe that they have not yet answered (plan `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, decision 5).
 */
import type { Answers } from "./answer-store.js";
import { APPLY_AS_ADULT_PATH, CHECK_ANSWERS_PATH, JOURNEY_START_PATH } from "./journey-paths.js";
import { fieldNames, type PageDefinition } from "./page-definition.js";
import { pageForPath } from "./page-registry.js";
import { isOptionalPage } from "./page-validation.js";

// A route is a handful of pages; the cap only stops a definition that loops from hanging a sign-in.
const MAX_STEPS = 50;

/**
 * Walk the route from the first page, following each answered page's own `next`, and stop at the first page with no
 * answer. A page with no fields, or with only optional ones, is answered once it is in `visited`: the draft's progress
 * is saved with a later page.
 * A route that reaches the summary lands there, and one that reaches the married-minor exit lands on the exit, so the
 * citizen is told again why the application cannot go on; any other page this service does not serve lands on the start.
 */
export function nextUnansweredPath(answers: Answers, visited: readonly string[]): string {
  let path = JOURNEY_START_PATH;

  for (let step = 0; step < MAX_STEPS; step++) {
    if (path === CHECK_ANSWERS_PATH || path === APPLY_AS_ADULT_PATH) return path;
    const page = pageForPath(path);
    if (!page) return JOURNEY_START_PATH;
    if (!isAnswered(page, answers, visited)) return path;
    path = page.next(answers);
  }
  return JOURNEY_START_PATH;
}

function isAnswered(page: PageDefinition, answers: Answers, visited: readonly string[]): boolean {
  const names = fieldNames(page);
  if ((names.length === 0 || isOptionalPage(page, answers)) && visited.includes(page.path)) return true;
  // As the summary's walk: one required answer missing means the page was not answered.
  if (page.fields.some((field) => field.required && field.type !== "multiupload" && answers[field.name] === undefined)) return false;
  return names.some((name) => answers[name] !== undefined);
}
