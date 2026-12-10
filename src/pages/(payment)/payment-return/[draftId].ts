/**
 * `/payment-return/{draftId}` — where GOV.UK Pay sends the citizen back to, by way of the api's return URL.
 *
 * A dispatcher rather than a page: it renders nothing, so it carries no copy. `settlePaymentReturn` reads the
 * payment and submits a paid draft; this only turns its answer into a response. See `../../../payment/payment-return.ts`.
 */
import type { Request, RequestHandler, Response } from "express";
import { endSession } from "../../../auth/citizen-session.js";
import { CONFIRMATION_PATH } from "../../../payment/payment-paths.js";
import { settlePaymentReturn } from "../../../payment/payment-return.js";
import { regenerateSession } from "../../../security/regenerate-session.js";

export const GET: RequestHandler = async (req, res) => {
  const outcome = await settlePaymentReturn(req.session, String(req.params.draftId));

  switch (outcome.kind) {
    case "redirect":
      res.redirect(303, outcome.path);
      return;
    case "submitted":
      // A new session id now the session holds a filed application, awaited so the reference is in Redis before
      // the redirect — see `security/regenerate-session.ts`.
      await regenerateSession(req);
      res.redirect(303, CONFIRMATION_PATH);
      return;
    case "signed-out":
      await signInAgain(req, res);
  }
};

/** The citizen's bearer is over. They sign in again and come straight back here, where the path's id restores the draft. */
async function signInAgain(req: Request, res: Response): Promise<void> {
  await endSession(req);
  res.redirect(303, `/login?returnTo=${encodeURIComponent(req.originalUrl)}`);
}
