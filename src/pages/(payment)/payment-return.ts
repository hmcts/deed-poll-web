/**
 * `/payment-return` with no draft id — the holding page's re-check, and any link that predates the id.
 *
 * Sends the citizen to the session's own return path, or to check your answers when the session holds no draft.
 * The id is never taken from anywhere but the session here.
 */
import { CHECK_ANSWERS_PATH, getJourney } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { paymentReturnPath } from "../../payment/payment-paths.js";

export const GET: RequestHandler = (req, res) => {
  const { applicationId } = getJourney(req.session);

  res.redirect(applicationId ? paymentReturnPath(applicationId) : CHECK_ANSWERS_PATH);
};
