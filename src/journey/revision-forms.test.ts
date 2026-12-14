/**
 * A page that saves or submits against a draft quotes the revision it was rendered from through a hidden field.
 * Without the field the post is "against what was read", so a window left open would overwrite or submit stale
 * answers silently. Nothing else fails when the field is dropped, so the templates are read here.
 */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { describe, expect, it } from "vitest";

const JOURNEY_PAGES_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), "../pages/(journey)");

const REVISION_INPUT = /<input[^>]*name="_revision"[^>]*value="\{\{ draftRevision \}\}"/;
const DRAFT_INPUT = /<input[^>]*name="_draft"[^>]*value="\{\{ draftId \}\}"/;

describe("journey forms that post against a draft", () => {
  it.each(["journey-question.njk", "check-answers.njk"])("should carry the draft revision in %s", (file) => {
    const template = readFileSync(path.join(JOURNEY_PAGES_DIR, file), "utf8");

    expect(template).toMatch(REVISION_INPUT);
  });

  it.each(["journey-question.njk", "check-answers.njk", "ajuploadsupporting.njk"])("should carry the draft id in %s", (file) => {
    const template = readFileSync(path.join(JOURNEY_PAGES_DIR, file), "utf8");

    expect(template).toMatch(DRAFT_INPUT);
  });
});
