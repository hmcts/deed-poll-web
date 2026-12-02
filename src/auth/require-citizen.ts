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
 * `/` is the start of the service. `/login` and `/oauth2/callback` are the flow itself. `/logout`, `/signed-out` and
 * `/session-timed-out` are where a session that is ending, or has just ended, goes. The footer pages and `/cookies`
 * are statutory content a visitor must be able to read first.
 */
const PUBLIC_PATHS = new Set([
  "/",
  "/login",
  "/oauth2/callback",
  "/logout",
  "/signed-out",
  "/session-timed-out",
  "/accessibility-statement",
  "/contact-us",
  "/privacy-policy",
  "/terms-and-conditions",
  "/cookies"
]);

/** Probes have no session, and assets are served under these in development and from `/assets` when built. */
const PUBLIC_PREFIXES = ["/health", "/assets/", "/@vite", "/@fs", "/src/", "/node_modules/", "/favicon"];

export function isPublicPath(path: string): boolean {
  return PUBLIC_PATHS.has(path) || PUBLIC_PREFIXES.some((prefix) => path.startsWith(prefix));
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
