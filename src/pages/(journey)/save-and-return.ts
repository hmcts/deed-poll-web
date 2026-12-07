/**
 * `/save-and-return`: tells the citizen their answers are saved, until when, and how to come back. It signs nothing
 * out (plan `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, decision 6).
 */
import { JOURNEY_START_PATH } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { respondToDraftFailure } from "../../journey/draft-failure.js";
import { openDraft } from "../../journey/draft-session.js";
import { saveAndReturnView } from "../../journey/saved-until.js";

export const GET: RequestHandler = async (req, res) => {
  const opened = await openDraft(req);
  if (!opened.ok) return respondToDraftFailure(opened.failure, req, res);

  res.render("save-and-return", { ...saveAndReturnView(req, res), continuePath: JOURNEY_START_PATH });
};
