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

/**
 * Throw unless every path `override` names is a path `base` has.
 *
 * A minor copy override is a partial of the page's own copy, so the mirror check alone would accept a
 * misspelt field name and the minor would silently read the adult wording. Called at module load, so
 * the typo fails on boot. A plain object recurses; anything else (a string, a function, an array) is a
 * leaf that replaces the base's whole.
 */
export function assertOverridesBase(id: string, base: unknown, override: unknown): void {
  const unknownPaths = overridePaths(base, override);
  if (unknownPaths.length) {
    throw new Error(`Page "${id}" minor copy overrides paths its copy does not have: ${unknownPaths.join(", ")}.`);
  }
}

/** `base` with `override` laid over it: plain objects merge per key, every other value replaces. */
export function withOverride<T>(base: T, override: CopyOverride<T>): T {
  if (!isPlainObject(base) || !isPlainObject(override)) return override as T;

  const merged: Record<string, unknown> = { ...base };
  for (const [key, value] of Object.entries(override)) {
    if (value !== undefined) merged[key] = withOverride(base[key], value as CopyOverride<unknown>);
  }
  return merged as T;
}

/** The copy object for this request's language. `res.locals.locale` is set by the starter's i18n. */
export function localeCopy<C>(copy: LocalisedCopy<C>, res: Response): C {
  return res.locals.locale === "cy" ? copy.cy : copy.en;
}

function overridePaths(base: unknown, override: unknown, prefix = ""): string[] {
  if (!isPlainObject(override)) return [];
  if (!isPlainObject(base)) return [prefix];

  return Object.entries(override).flatMap(([key, child]) => {
    const path = prefix ? `${prefix}.${key}` : key;
    if (!(key in base)) return [path];
    return overridePaths(base[key], child, path);
  });
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return value !== null && typeof value === "object" && !Array.isArray(value);
}

function copyPaths(value: unknown, prefix = ""): string[] {
  if (value === null || typeof value !== "object") return [prefix];
  return Object.entries(value).flatMap(([key, child]) => copyPaths(child, prefix ? `${prefix}.${key}` : key));
}

/**
 * A deep partial of a copy object. Functions and arrays replace whole: a sentence-builder or a list of
 * paragraphs is one piece of copy, and merging a list by index would leave the adult's last line behind.
 */
export type CopyOverride<T> = T extends (...args: never[]) => unknown
  ? T
  : T extends readonly unknown[]
    ? T
    : T extends object
      ? { [K in keyof T]?: CopyOverride<T[K]> }
      : T;

/** A page's copy in both languages. Identical in structure, by `assertMirroredCopy`. */
export interface LocalisedCopy<C> {
  en: C;
  cy: C;
}
