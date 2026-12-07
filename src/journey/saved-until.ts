/**
 * "Your answers are saved until {date}" (plan `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, decision 6).
 *
 * The date is the draft's `expires_at`, so it is whatever the Delivery Manager's setting made it, never a number
 * written here.
 */
import type { Request, Response } from "express";
import { assertMirroredCopy, localeCopy } from "./page-copy.js";

export const SAVE_AND_RETURN_PATH = "/save-and-return";

const en = {
  savedUntil: "Your answers are saved until {date}.",
  link: "Save and come back later",
  title: "Your answers are saved",
  notSavedYet: "Your answers are saved as you continue from each page. Answer the first question and we will save it.",
  comeBack: "To come back, sign in to this service again. You will go to the next question you have not answered.",
  continue: "Continue your application"
};
// Mirrors en pending translation, as elsewhere.
const cy: typeof en = { ...en };
assertMirroredCopy("saved-until", { en, cy });

/** The draft's expiry for this request, noted when it is read or created. Per request, so nothing is kept. */
const EXPIRIES = new WeakMap<Request, string>();

export function noteExpiry(req: Request, expiresAt: string): void {
  EXPIRIES.set(req, expiresAt);
}

/** Make the line and the link available to the template. Nothing is set while there is no draft. */
export function showSavedUntil(req: Request, res: Response): void {
  const sentence = savedUntilSentence(req, res);
  if (!sentence) return;
  res.locals.savedUntil = sentence;
  res.locals.saveAndReturn = { href: SAVE_AND_RETURN_PATH, text: localeCopy({ en, cy }, res).link };
}

/** What the "save and come back later" page says. */
export function saveAndReturnView(req: Request, res: Response): Record<string, unknown> {
  const copy = localeCopy({ en, cy }, res);
  return {
    title: copy.title,
    savedUntil: savedUntilSentence(req, res) ?? copy.notSavedYet,
    comeBack: copy.comeBack,
    continueText: copy.continue
  };
}

function savedUntilSentence(req: Request, res: Response): string | undefined {
  const expiresAt = EXPIRIES.get(req);
  if (!expiresAt) return undefined;
  const date = new Date(expiresAt);
  if (Number.isNaN(date.getTime())) return undefined;

  const formatted = new Intl.DateTimeFormat(res.locals.locale === "cy" ? "cy-GB" : "en-GB", {
    day: "numeric",
    month: "long",
    year: "numeric",
    timeZone: "Europe/London"
  }).format(date);
  return localeCopy({ en, cy }, res).savedUntil.replace("{date}", formatted);
}
