import { JOURNEY_START_PATH } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";

/** GOV.UK owns the guidance page; its Start now button enters this service at `/`. */
export const GET: RequestHandler = (_req, res) => {
  res.redirect(JOURNEY_START_PATH);
};
