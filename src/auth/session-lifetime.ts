/**
 * The idle and absolute limits on a signed-in session, decided from the timestamps the session holds (plan
 * `docs/plans/20261201-citizen-sign-in.md`, decision 5; ADR-0012).
 *
 * **Why timestamps, and not the record vanishing.** Before sign-in existed, the store forgot a session after 24 idle
 * minutes, so a later request looked like a visitor who never signed in. Then nothing could end the citizen's IDAM
 * session, and the next "Start now" would sign whoever was at the computer straight back in. So a signed-in record is
 * kept until the absolute limit (`sessionStoreTtl`), and this middleware decides.
 *
 * A session past either limit ends here, then at IDAM, then lands on `/session-timed-out`. Not a redirect to
 * `/login`: the IDAM session usually outlives ours. While IDAM cannot be discovered, only the local end happens.
 *
 * **No refresh.** The absolute limit is never later than the access token's expiry, so a session never holds a token
 * that no longer works.
 *
 * Mounted before `requireCitizen`, so a timed-out request is ended rather than treated as signed in.
 */
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { SessionData } from "express-session";
import { ABSOLUTE_TIMEOUT_HOURS, IDLE_TIMEOUT_MINUTES } from "../security/session.js";
import { endSession, type SessionCitizen, signedInCitizen, touchLastSeen } from "./citizen-session.js";
import { endSessionUrl } from "./idam.js";
import { readIdamSettings } from "./idam-settings.js";
import { isPublicPath } from "./require-citizen.js";

export const TIMED_OUT_PATH = "/session-timed-out";

export const IDLE_SECONDS = IDLE_TIMEOUT_MINUTES * 60;

/** The longest a sign-in lasts, however active the citizen. The token's own expiry is usually sooner. */
export const ABSOLUTE_SECONDS = ABSOLUTE_TIMEOUT_HOURS * 60 * 60;

/** How long an anonymous record lives: the idle limit, as before sign-in existed. */
const ANONYMOUS_STORE_TTL_SECONDS = IDLE_SECONDS;

/** A little past the absolute limit, so a request arriving just after it still finds the record to end. */
const SIGNED_IN_STORE_GRACE_SECONDS = 5 * 60;

/** Activity is written at most this often, so most requests change nothing in the store. */
const LAST_SEEN_RESOLUTION_SECONDS = 60;

/** What a just-ended session still needs: to finish signing out, and to read why. */
const EXEMPT_PATHS = new Set(["/logout", "/signed-out", TIMED_OUT_PATH]);

export function sessionLifetime(): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const citizen = signedInCitizen(req.session);
    if (!citizen || EXEMPT_PATHS.has(req.path)) return next();

    const now = Math.floor(Date.now() / 1000);
    if (hasEnded(citizen, now)) {
      const idToken = await endSession(req);
      const address = await endSessionUrl(readIdamSettings(), idToken, TIMED_OUT_PATH);
      return res.redirect(303, address ?? TIMED_OUT_PATH);
    }

    // Public pages are not activity: the start page can sit open in a browser with nobody there.
    if (!isPublicPath(req.path) && now - citizen.lastSeenAt >= LAST_SEEN_RESOLUTION_SECONDS) touchLastSeen(req.session, now);
    next();
  };
}

/** Seconds the store keeps a record from each write. */
export function sessionStoreTtl(sess: SessionData): number {
  const citizen = signedInCitizen(sess as unknown as Parameters<typeof signedInCitizen>[0]);
  if (!citizen) return ANONYMOUS_STORE_TTL_SECONDS;

  return Math.max(1, absoluteEnd(citizen) - Math.floor(Date.now() / 1000) + SIGNED_IN_STORE_GRACE_SECONDS);
}

function hasEnded(citizen: SessionCitizen, now: number): boolean {
  return now >= absoluteEnd(citizen) || now - citizen.lastSeenAt >= IDLE_SECONDS;
}

function absoluteEnd(citizen: SessionCitizen): number {
  return Math.min(citizen.authenticatedAt + ABSOLUTE_SECONDS, citizen.expiresAt);
}
