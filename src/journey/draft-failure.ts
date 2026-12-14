/**
 * What the citizen is shown when their saved application cannot be read or saved (plan
 * `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, decision 4).
 *
 * Only a 401 ends the session. An api that is down, slow or refusing leaves the citizen where they are, because ending
 * their sign-in would cost them more than the failure did.
 */
import { START_AGAIN_PATH } from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { endAndLandOnTimedOut } from "../auth/session-lifetime.js";
import { TOO_MANY_DRAFTS_PATH } from "../dashboard/dashboard-paths.js";
import type { DraftFailure } from "./draft-session.js";
import { assertMirroredCopy, localeCopy } from "./page-copy.js";

const en = {
  gone: {
    title: "Your saved application is no longer available",
    body: "It was deleted, or it was kept for the time we keep applications and has now expired. Your answers have not been kept.",
    action: "Start a new application"
  },
  unavailable: {
    title: "Sorry, there is a problem with the service",
    body: "We could not read your saved application. Try again in a few minutes."
  },
  // Shown in the error summary of the page the citizen is on, beside what they entered.
  messages: {
    stale: "This application was changed in another window, so your answers on this page have not been saved. Check them, then continue again.",
    "too-large": "Your answers are too long to save. Shorten them and try again.",
    unavailable: "We could not save your answers because the service is unavailable. Try again in a few minutes."
  }
};

// Mirrors en pending translation, as elsewhere.
const cy: typeof en = { ...en };
assertMirroredCopy("draft-failure", { en, cy });

/**
 * Answer the request for a failure. `rerender` shows the page the citizen posted, with their input and the message in an
 * error summary; without one (a GET) the notice page stands in.
 */
export async function respondToDraftFailure(failure: DraftFailure, req: Request, res: Response, rerender?: (message: string) => void): Promise<void> {
  const copy = localeCopy({ en, cy }, res);

  switch (failure) {
    case "session-over":
      await endAndLandOnTimedOut(req, res, "token-refused");
      return;
    case "gone":
      res.render("draft-notice", { title: copy.gone.title, body: copy.gone.body, actionText: copy.gone.action, startAgainPath: START_AGAIN_PATH });
      return;
    case "too-many":
      // "Your applications" lists the drafts, so it is where the citizen can finish or delete one (plan 5b decision 6).
      res.redirect(303, TOO_MANY_DRAFTS_PATH);
      return;
    default: {
      const message = copy.messages[failure];
      if (rerender) return rerender(message);
      res.status(503).render("draft-notice", { title: copy.unavailable.title, body: copy.unavailable.body });
    }
  }
}
