/**
 * The two things every page in this service does with its `en`/`cy` objects: check that they mirror
 * each other, and pick the one this request needs.
 *
 * Extracted from `journey-page.ts` because the payment pages are not journey questions — they have no
 * fields, no validation and no next page — but they carry the same two-locale copy objects and must
 * fail on boot in the same way when the Welsh drifts from the English.
 */
import type { Response } from "express";

/**
 * Throw unless `cy` has exactly the leaf paths `en` has.
 *
 * Compared by STRUCTURE rather than by a key-by-key type: a copy object nests three deep (page →
 * field → option) and TypeScript cannot express "the same option keys" across two object literals.
 * Called at module load, so a page whose Welsh is missing a label fails on boot rather than rendering
 * English to a Welsh applicant.
 */
export function assertMirroredCopy(id: string, copy: LocalisedCopy<unknown>): void {
  const en = copyPaths(copy.en);
  const cy = new Set(copyPaths(copy.cy));
  const missing = en.filter((path) => !cy.has(path));
  const extra = [...cy].filter((path) => !en.includes(path));

  if (missing.length || extra.length) {
    throw new Error(
      `Page "${id}" cy copy does not mirror en.` +
        (missing.length ? ` Missing from cy: ${missing.join(", ")}.` : "") +
        (extra.length ? ` Not in en: ${extra.join(", ")}.` : "")
    );
  }
}

/** The copy object for this request's language. `res.locals.locale` is set by the starter's i18n. */
export function localeCopy<C>(copy: LocalisedCopy<C>, res: Response): C {
  return res.locals.locale === "cy" ? copy.cy : copy.en;
}

function copyPaths(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) => copyPaths(child, prefix ? `${prefix}.${key}` : key));
}

/** A page's copy in both languages. Identical in structure, by `assertMirroredCopy`. */
export interface LocalisedCopy<C> {
  en: C;
  cy: C;
}
