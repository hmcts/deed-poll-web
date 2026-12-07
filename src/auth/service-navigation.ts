/**
 * "Sign out" under the header while a citizen is signed in (plan Task 7). It links to `/logout`, whose page posts,
 * so following the link signs nobody out by itself.
 *
 * Mounted after `configureGovuk`, which sets `res.locals.locale`.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { signedInCitizen } from "./citizen-session.js";

const SIGN_OUT = { en: "Sign out", cy: "Allgofnodi" };

export function serviceNavigation(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (signedInCitizen(req.session)) {
      res.locals.serviceNavigation = [{ href: "/logout", text: res.locals.locale === "cy" ? SIGN_OUT.cy : SIGN_OUT.en }];
    }
    next();
  };
}
