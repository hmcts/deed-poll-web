/**
 * `/`, where GOV.UK's guidance page "Start now" enters the service. GOV.UK owns the start page, so there is none here
 * (plan decision 3, Birch's P1-3): a visitor goes to the public eligibility check, and a citizen already signed in
 * goes to "Your applications" (plan `docs/plans/20261214-citizen-3b-dashboard.md`, decision 4).
 */
import type { RequestHandler } from "express";
import { signedInCitizen } from "../auth/citizen-session.js";
import { APPLICATIONS_PATH } from "../dashboard/dashboard-paths.js";

export const GET: RequestHandler = (req, res) => {
  res.redirect(signedInCitizen(req.session) ? APPLICATIONS_PATH : "/eligibility");
};
