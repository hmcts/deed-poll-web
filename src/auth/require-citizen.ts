/**
 * Requires a signed-in citizen for everything except an explicit allowlist (plan decision 3).
 *
 * **Mounted once, globally, and an allowlist**, as deed-poll-admin's `require-auth.ts` is: a page has to be asked
 * to be public, so a journey page added later is covered without anyone remembering. Do not invert it.
 *
 * A GET is sent to sign in and brought back. Anything else is sent to sign in and then to `/`, with a 303 so the
 * browser follows with a GET: replaying a form after sign-in would submit answers the citizen has not seen since.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { signedInCitizen } from "./citizen-session.js";

/**
 * Reachable without signing in.
 *
 * `/` is where GOV.UK's "Start now" enters, and `/eligibility` with its warning page is the check before sign-in. `/login` and `/oauth2/callback` are the flow itself. `/logout`, `/signed-out` and
 * `/session-timed-out` are where a session that is ending, or has just ended, goes. The footer pages and `/cookies`
 * are statutory content a visitor must be able to read first, and `/cookies/save-preferences` is where the cookie
 * banner and the cookie page post a visitor's choice (`configureCookieManager`).
 */
const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/oauth2/callback",
  "/eligibility",
  "/eligibility/may-not-be-eligible",
  "/logout",
  "/signed-out",
  "/session-timed-out",
  "/accessibility-statement",
  "/contact-us",
  "/privacy-policy",
  "/terms-and-conditions",
  "/cookies",
  "/cookies/save-preferences",
  "/health",
  "/favicon.ico"
]);

/** Exact paths for the probes and the icon, so a page later called `/healthcare` is not public by accident. */
const PUBLIC_PREFIXES = ["/health/", "/assets/"];

/**
 * Served by Vite's middleware in development only. In a deployed pod nothing answers them, and they are not
 * made public there (Birch's review, P1-6).
 */
const DEVELOPMENT_PREFIXES = ["/@vite/", "/@fs/", "/src/", "/node_modules/"];

export function isPublicPath(path: string, isProduction = process.env.NODE_ENV === "production"): boolean {
  if (PUBLIC_PATHS.has(path) || PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix))) return true;
  return !isProduction && DEVELOPMENT_PREFIXES.some((prefix) => path.startsWith(prefix));
}

export function requireCitizen(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    if (isPublicPath(req.path) || signedInCitizen(req.session)) return next();

    if (req.method === "GET" || req.method === "HEAD") {
      // `originalUrl` is this request's own path and query, never an absolute URL; `/login` checks it again.
      return res.redirect(`/login?returnTo=${encodeURIComponent(req.originalUrl)}`);
    }
    res.redirect(303, "/login");
  };
}
