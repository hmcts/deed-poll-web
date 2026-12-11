/**
 * "Sign out" under the header while a citizen is signed in (plan Task 7). A button in a form that posts to `/logout`,
 * so one click signs out and a link on another site cannot; `site-header.njk` renders an item with an `action` so.
 *
 * Mounted after `configureGovuk`, which sets `res.locals.locale`.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { signedInCitizen } from "./citizen-session.js";

const SIGN_OUT = { en: "Sign out", cy: "Allgofnodi" };

export function serviceNavigation(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (signedInCitizen(req.session)) {
      res.locals.serviceNavigation = [{ action: "/logout", text: res.locals.locale === "cy" ? SIGN_OUT.cy : SIGN_OUT.en }];
    }
    next();
  };
}
