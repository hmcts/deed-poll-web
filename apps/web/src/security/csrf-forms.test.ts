/**
 * The guard on the one failure mode a CSRF token has: a form that does not carry it.
 *
 * `csrfProtection` refuses a POST with no token, so a form that omits the hidden field is not insecure —
 * it is BROKEN, and broken in a way that only shows up when someone presses Continue on that one page.
 * A test that reads the templates catches it at build time, which is where a new page is written.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "glob";
import { describe, expect, it } from "vitest";

const HERE = path.dirname(fileURLToPath(import.meta.url));

const PAGES_DIR = path.join(HERE, "../pages");

/**
 * The starter's own views, which `configureCookieManager` mounts a POST route for.
 *
 * Included because `app.ts` mounts the CSRF gate BEFORE the cookie manager precisely so that route is
 * covered, and a template that ships from a lib is exactly the one nobody in this repo thinks to check.
 * Resolved from the workspace rather than from `node_modules`, so an edit to the lib is what the test
 * reads.
 */
const STARTER_VIEWS_DIR = path.join(HERE, "../../../../libs/express-govuk-starter/src");

const CSRF_INCLUDE = '{% include "csrf-token.njk" %}';

/** The raw hidden input the starter's own templates use, which is what the include renders. */
const CSRF_INPUT = /<input[^>]*name="_csrf"/gi;

/** An opening form tag that posts. A `method="get"` form changes nothing and carries no token. */
const POSTING_FORM = /<form[^>]*method="post"/gi;

describe("posting forms", () => {
  const templates = [
    ...globSync("**/*.njk", { cwd: PAGES_DIR }).map((file) => ({ file, content: readFileSync(path.join(PAGES_DIR, file), "utf8") })),
    ...globSync("**/*.njk", { cwd: STARTER_VIEWS_DIR }).map((file) => ({
      file: `express-govuk-starter/${file}`,
      content: readFileSync(path.join(STARTER_VIEWS_DIR, file), "utf8")
    }))
  ];

  it("should find the templates to check, so an empty glob cannot pass vacuously", () => {
    expect(templates.length).toBeGreaterThan(20);
    expect(templates.some(({ content }) => content.match(POSTING_FORM))).toBe(true);
  });

  it("should include the CSRF token in every posting form", () => {
    const missing = templates
      .filter(({ content }) => content.match(POSTING_FORM))
      .filter(({ content }) => forms(content) > tokens(content))
      .map(({ file }) => file);

    expect(missing).toEqual([]);
  });

  it("should cover the cookie-preferences form the cookie manager posts to", () => {
    const preferences = templates.find(({ file }) => file.endsWith("cookie-preferences.njk"));

    // Named rather than left to the sweep above: if the starter's views ever stop being reachable from
    // here, the sweep goes quietly green over zero lib templates.
    expect(preferences, "the starter's cookie-preferences template was not found").toBeDefined();
    expect(tokens(preferences?.content ?? "")).toBeGreaterThan(0);
  });

  it("should not include a token where there is no form to submit it", () => {
    const stray = templates.filter(({ content }) => !content.match(POSTING_FORM) && content.includes(CSRF_INCLUDE)).map(({ file }) => file);

    expect(stray).toEqual([]);
  });
});

/** How many posting forms one template opens — a page may have more than one, as the upload page does. */
function forms(content: string): number {
  return content.match(POSTING_FORM)?.length ?? 0;
}

/** How many tokens a template carries, by either route: this app's include, or a raw hidden input. */
function tokens(content: string): number {
  return occurrences(content, CSRF_INCLUDE) + (content.match(CSRF_INPUT)?.length ?? 0);
}

function occurrences(content: string, needle: string): number {
  return content.split(needle).length - 1;
}
