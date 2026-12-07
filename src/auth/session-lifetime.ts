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
import { readPaymentBinding } from "../payment/payment-binding.js";
import { PAYMENT_RETURN_PATH } from "../payment/payment-paths.js";
import { ABSOLUTE_TIMEOUT_HOURS, IDLE_TIMEOUT_MINUTES } from "../security/session.js";
import { endSession, peekFlow, type SessionCitizen, signedInCitizen, touchLastSeen } from "./citizen-session.js";
import { endSessionUrl } from "./idam.js";
import { readIdamSettings } from "./idam-settings.js";
import { isPublicPath } from "./require-citizen.js";

export const TIMED_OUT_PATH = "/session-timed-out";

export const IDLE_SECONDS = IDLE_TIMEOUT_MINUTES * 60;

/** The longest a sign-in lasts, however active the citizen. The token's own expiry is usually sooner. */
export const ABSOLUTE_SECONDS = ABSOLUTE_TIMEOUT_HOURS * 60 * 60;

/** How long an anonymous record lives: the idle limit, as before sign-in existed. */
const ANONYMOUS_STORE_TTL_SECONDS = IDLE_SECONDS;

/**
 * A visitor part-way through signing in, who may be creating an account and waiting for IDAM's activation email: long
 * enough that the flow, where they were going and their eligibility answer are still there when they come back.
 */
const SIGN_IN_FLOW_STORE_TTL_SECONDS = 2 * 60 * 60;

/** Probes, assets and the icon: never the citizen's activity, and never what ends a session. */
const PROBE_AND_ASSET_PATHS = new Set(["/health", "/favicon.ico"]);
const PROBE_AND_ASSET_PREFIXES = ["/health/", "/assets/", "/@vite/", "/@fs/", "/src/", "/node_modules/"];

/** A little past the absolute limit, so a request arriving just after it still finds the record to end. */
const SIGNED_IN_STORE_GRACE_SECONDS = 5 * 60;

/** Activity is written at most this often, so most requests change nothing in the store. */
const LAST_SEEN_RESOLUTION_SECONDS = 60;

/** What a just-ended session still needs: to finish signing out, and to read why. */
const EXEMPT_PATHS = new Set(["/logout", "/signed-out", TIMED_OUT_PATH]);

export function sessionLifetime(): RequestHandler {
  return async (req: Request, res: Response, next: NextFunction) => {
    const citizen = signedInCitizen(req.session);
    if (!citizen || EXEMPT_PATHS.has(req.path) || isProbeOrAsset(req.path)) return next();

    const now = Math.floor(Date.now() / 1000);
    if (hasEnded(citizen, now)) {
      // Only the citizen's own navigation, or a form, may spend the timeout (Birch's review, finding 2). A favicon,
      // a prefetch or a late image would be redirected to IDAM's end-session without IDAM's cookie, so IDAM's
      // session would survive and the real navigation after it would be signed straight back in. Left for the next
      // navigation instead, as deed-poll-admin does. Refused rather than passed on: the headers are the client's to
      // set, and passing on would serve the expired session's pages to anyone who sends them.
      if (isBackgroundRequest(req)) return res.sendStatus(401);

      // Back from GOV.UK Pay, which allows 90 minutes against our 24 (Steve, 2026-12-02; Birch's review, finding 3).
      // The session still ends here, but IDAM's is left alone and the citizen goes straight back through sign-in to
      // their payment outcome, which the payment binding cookie restores. Only with that cookie, so only in a
      // browser that started a payment in the last 150 minutes: anywhere else this path times out like any page.
      if (req.path === PAYMENT_RETURN_PATH && readPaymentBinding(req) !== null) {
        await endSession(req);
        return res.redirect(303, `/login?returnTo=${encodeURIComponent(req.originalUrl)}`);
      }
      return endAndLandOnTimedOut(req, res);
    }

    // Public pages are not activity: the start page can sit open in a browser with nobody there.
    if (!isPublicPath(req.path) && !isBackgroundRequest(req) && now - citizen.lastSeenAt >= LAST_SEEN_RESOLUTION_SECONDS) touchLastSeen(req.session, now);
    next();
  };
}

/** End the session here and at IDAM, then land on the timed-out page: what a limit passing does, and what IDAM refusing the token does. */
export async function endAndLandOnTimedOut(req: Request, res: Response): Promise<void> {
  const idToken = await endSession(req);
  const address = await endSessionUrl(readIdamSettings(), idToken, TIMED_OUT_PATH);
  res.redirect(303, address ?? TIMED_OUT_PATH);
}

/** Seconds the store keeps a record from each write. */
export function sessionStoreTtl(sess: SessionData): number {
  const session = sess as unknown as Parameters<typeof signedInCitizen>[0];
  const citizen = signedInCitizen(session);
  if (!citizen) return peekFlow(session as NonNullable<typeof session>) ? SIGN_IN_FLOW_STORE_TTL_SECONDS : ANONYMOUS_STORE_TTL_SECONDS;

  return Math.max(1, absoluteEnd(citizen) - Math.floor(Date.now() / 1000) + SIGNED_IN_STORE_GRACE_SECONDS);
}

function isProbeOrAsset(path: string): boolean {
  return PROBE_AND_ASSET_PATHS.has(path) || PROBE_AND_ASSET_PREFIXES.some((prefix) => path.startsWith(prefix));
}

/** A GET the browser made for itself rather than for the citizen: a subresource, a fetch, a prefetch or a prerender. */
function isBackgroundRequest(req: Request): boolean {
  if (req.method !== "GET" && req.method !== "HEAD") return false;
  const mode = req.get("sec-fetch-mode");
  return (mode !== undefined && mode !== "navigate") || req.get("sec-purpose") !== undefined;
}

function hasEnded(citizen: SessionCitizen, now: number): boolean {
  return now >= absoluteEnd(citizen) || now - citizen.lastSeenAt >= IDLE_SECONDS;
}

function absoluteEnd(citizen: SessionCitizen): number {
  return Math.min(citizen.authenticatedAt + ABSOLUTE_SECONDS, citizen.expiresAt);
}
