/**
 * "Your answers are saved until {date}", and the "Save and sign out" button beside it (plan
 * `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, decision 6, which now signs out: a citizen who chose
 * to come back later and was left signed in, on a page that only offered to carry on, took it that nothing had happened).
 *
 * The date is the draft's `expires_at`, so it is whatever the Delivery Manager's setting made it, never a number
 * written here.
 */
import type { Request, Response } from "express";
import { assertMirroredCopy, localeCopy } from "./page-copy.js";

/** The submit button a journey form posts to say "save this page, then sign out" rather than "continue". */
export const SAVE_AND_SIGN_OUT = { name: "_action", value: "save-and-sign-out" } as const;

const en = {
  savedUntil: "Your answers are saved until {date}.",
  button: "Save and sign out"
};
// Mirrors en pending translation, as elsewhere.
const cy: typeof en = { ...en };
assertMirroredCopy("saved-until", { en, cy });

/** The draft's expiry for this request, noted when it is read or created. Per request, so nothing is kept. */
const EXPIRIES = new WeakMap<Request, string>();

export function noteExpiry(req: Request, expiresAt: string): void {
  EXPIRIES.set(req, expiresAt);
}

/** Make the line and the button available to the template. Nothing is set while there is no draft. */
export function showSavedUntil(req: Request, res: Response): void {
  const sentence = savedUntilSentence(req, res);
  if (!sentence) return;
  res.locals.savedUntil = sentence;
  res.locals.saveAndSignOut = { ...SAVE_AND_SIGN_OUT, text: localeCopy({ en, cy }, res).button };
}

/** A date the way the service writes one, "14 December 2026", in London time; undefined for one that is not a date. */
export function longDate(iso: string, res: Response): string | undefined {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return undefined;

  return new Intl.DateTimeFormat(res.locals.locale === "cy" ? "cy-GB" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London"
  }).format(date);
}

/** Whether a journey page's POST came from its "Save and sign out" button. */
export function isSaveAndSignOut(req: Request): boolean {
  return req.body?.[SAVE_AND_SIGN_OUT.name] === SAVE_AND_SIGN_OUT.value;
}

function savedUntilSentence(req: Request, res: Response): string | undefined {
  const expiresAt = EXPIRIES.get(req);
  if (!expiresAt) return undefined;
  const formatted = longDate(expiresAt, res);
  if (!formatted) return undefined;
  return localeCopy({ en, cy }, res).savedUntil.replace("{date}", formatted);
}
