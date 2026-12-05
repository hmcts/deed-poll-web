/**
 * `/`, where GOV.UK's guidance page "Start now" enters the service. GOV.UK owns the start page, so there is none here
 * (plan decision 3, Birch's P1-3): a visitor goes to the public eligibility check, and a citizen already signed in
 * carries on with the application.
 */
import { JOURNEY_START_PATH } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { signedInCitizen } from "../auth/citizen-session.js";

export const GET: RequestHandler = (req, res) => {
  res.redirect(signedInCitizen(req.session) ? JOURNEY_START_PATH : "/eligibility");
};
