/**
 * `/eligibility`: who can use the service, and the one question that can rule someone out before they are asked to
 * create an account (plan decision 3). Public. GOV.UK's guidance page is the start of the service, so this is where
 * its "Start now" lands, by way of `/`.
 */
import type { Request, Response } from "express";
import { isNationalityOption, mayBeIneligible, NATIONALITY_FIELD, NATIONALITY_OPTIONS, recordEligibility } from "../../eligibility/eligibility.js";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";

const SIGN_IN_TO_START = `/login?returnTo=${encodeURIComponent("/journeytype")}`;

const en = {
  title: "Before you start",
  canUse:
    "You can use this service to apply to change a name by enrolled deed poll if the person whose name is changing is a British citizen, a British dependent territories citizen or a Commonwealth citizen.",
  account: "You will need to sign in, or create an account, to make an application. You can save it and come back to it.",
  legend: "What is the nationality of the person whose name is changing?",
  errorSummaryTitle: "There is a problem",
  errorMessage: "Select the nationality of the person whose name is changing",
  options: {
    "British citizen": "British citizen",
    "British dependent territories citizen": "British dependent territories citizen",
    "Commonwealth citizen": "Commonwealth citizen",
    "None of these": "None of these"
  },
  button: "Continue"
};
// Mirrors en pending translation, as elsewhere.
const cy = { ...en, options: { ...en.options } };
assertMirroredCopy("eligibility", { en, cy });

export const GET = (_req: Request, res: Response) => {
  res.render("eligibility/index", view(res));
};

export const POST = (req: Request, res: Response) => {
  const nationality = (req.body as Record<string, unknown> | undefined)?.[NATIONALITY_FIELD];
  if (!isNationalityOption(nationality)) {
    const copy = localeCopy({ en, cy }, res);
    return res.status(400).render("eligibility/index", { ...view(res), errors: [{ text: copy.errorMessage, href: `#${NATIONALITY_FIELD}` }] });
  }

  recordEligibility(req.session, nationality);
  res.redirect(303, mayBeIneligible(nationality) ? "/eligibility/may-not-be-eligible" : SIGN_IN_TO_START);
};

function view(res: Response): Record<string, unknown> {
  const copy = localeCopy({ en, cy }, res);
  return {
    en,
    cy,
    field: NATIONALITY_FIELD,
    items: NATIONALITY_OPTIONS.map((value) => ({ value, text: copy.options[value as keyof typeof copy.options] ?? value }))
  };
}
