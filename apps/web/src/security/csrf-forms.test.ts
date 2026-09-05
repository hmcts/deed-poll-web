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

const PAGES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../pages");

const CSRF_INCLUDE = '{% include "csrf-token.njk" %}';

/** An opening form tag that posts. A `method="get"` form changes nothing and carries no token. */
const POSTING_FORM = /<form[^>]*method="post"/gi;

describe("posting forms", () => {
  const templates = globSync("**/*.njk", { cwd: PAGES_DIR }).map((file) => ({
    file,
    content: readFileSync(path.join(PAGES_DIR, file), "utf8")
  }));

  it("should find the templates to check, so an empty glob cannot pass vacuously", () => {
    expect(templates.length).toBeGreaterThan(20);
    expect(templates.some(({ content }) => content.match(POSTING_FORM))).toBe(true);
  });

  it("should include the CSRF token in every posting form", () => {
    const missing = templates
      .filter(({ content }) => content.match(POSTING_FORM))
      .filter(({ content }) => forms(content) > occurrences(content, CSRF_INCLUDE))
      .map(({ file }) => file);

    expect(missing).toEqual([]);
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

function occurrences(content: string, needle: string): number {
  return content.split(needle).length - 1;
}
