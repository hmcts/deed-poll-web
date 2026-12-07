/**
 * `/eligibility/may-not-be-eligible`: the warning before sign-in for "None of these". Public.
 *
 * It warns rather than stops, as `/cannot-use-this-service` does in the journey: the mapping from nationality to the
 * British Nationality Act is not validated, so a caseworker decides (`libs/deed-poll-journey`'s
 * `cannot-use-this-service.ts`).
 */
import type { Request, Response } from "express";
import { assertMirroredCopy } from "../../journey/page-copy.js";

const en = {
  title: "You may not be able to use this service",
  body: "This service is for applications where the person whose name is changing is a British citizen, a British dependent territories citizen or a Commonwealth citizen.",
  action: "You can still apply, and a member of staff will decide whether the application can go ahead.",
  continueLink: "Continue to sign in",
  backLink: "Change your answer"
};
// Mirrors en pending translation, as elsewhere.
const cy = { ...en };
assertMirroredCopy("may-not-be-eligible", { en, cy });

export const GET = (_req: Request, res: Response) => {
  res.render("eligibility/may-not-be-eligible", { en, cy, signInPath: `/login?returnTo=${encodeURIComponent("/journeytype")}`, changePath: "/eligibility" });
};
