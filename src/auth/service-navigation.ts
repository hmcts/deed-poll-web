/**
 * "Sign out" under the header while a citizen is signed in (plan Task 7). A button in a form that posts to `/logout`,
 * so one click signs out and a link on another site cannot; `site-header.njk` renders an item with an `action` so.
 *
 * "Your applications", a link to the dashboard, comes first (plan `docs/plans/20261214-citizen-3b-dashboard.md`,
 * decision 5). Its `cy` is the English text until translated (decision 6).
 *
 * Mounted after `configureGovuk`, which sets `res.locals.locale`.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { APPLICATIONS_PATH } from "../dashboard/dashboard-paths.js";
import { signedInCitizen } from "./citizen-session.js";

const YOUR_APPLICATIONS = { en: "Your applications", cy: "Your applications" };
const SIGN_OUT = { en: "Sign out", cy: "Allgofnodi" };

export function serviceNavigation(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (signedInCitizen(req.session)) {
      const isWelsh = res.locals.locale === "cy";
      res.locals.serviceNavigation = [
        { href: APPLICATIONS_PATH, text: isWelsh ? YOUR_APPLICATIONS.cy : YOUR_APPLICATIONS.en },
        { action: "/logout", text: isWelsh ? SIGN_OUT.cy : SIGN_OUT.en }
      ];
    }
    next();
  };
}
