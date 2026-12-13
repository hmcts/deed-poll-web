/**
 * CSRF protection: a synchroniser token, checked on every state-changing request.
 *
 * The citizen is anonymous (plan 01 decision 3), so there is no account to take over — but the session
 * holds a part-finished application, and every POST in this service either changes an answer, sends the
 * application, or starts a payment. A page on another site can make a browser POST here; without a
 * token it could add an answer to someone's live application, or press Submit for them.
 *
 * The token is held in the session and compared with the one the form submitted. A double-submit cookie
 * would be the alternative, and is weaker here for a specific reason: it trusts a cookie the browser
 * sends automatically, and this service must accept a cross-site GET back from the payment provider,
 * which is exactly the flow `sameSite: 'lax'` permits.
 *
 * ONE middleware, mounted before every route, rather than a check per handler: the failure mode of the
 * per-handler version is a route that forgot, and a route that forgets is invisible.
 */
import { randomBytes, timingSafeEqual } from "node:crypto";
import { START_AGAIN_PATH } from "@hmcts/deed-poll-journey";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import type { Session } from "express-session";
import { assertMirroredCopy, localeCopy } from "../journey/page-copy.js";
import { recordSecurityEvent } from "./security-event.js";

/** The form field carrying the token. Named `_csrf` because that is what the template's own forms use. */
export const CSRF_FIELD = "_csrf";

/**
 * Header the token may arrive in instead, for a fetch that has no form.
 *
 * Nothing in this service uses it — every page works without JavaScript — but a rejected request with
 * no explanation is expensive to debug, and a service that later adds an enhanced control should not
 * have to reopen this file to find out how.
 */
const CSRF_HEADER = "x-csrf-token";

/** Methods that must not change anything, so they carry no token. */
const SAFE_METHODS = new Set(["GET", "HEAD", "OPTIONS"]);

const TOKEN_BYTES = 32;

const en = {
  title: "The page has expired",
  body: "This happens if you have not used the service for 24 minutes, or if you have more than one tab open.",
  action: "Start again to make your application.",
  linkText: "Start again"
};

const cy: typeof en = {
  title: "Mae'r dudalen wedi dod i ben",
  body: "Mae hyn yn digwydd os nad ydych wedi defnyddio'r gwasanaeth am 24 munud, neu os oes gennych fwy nag un tab ar agor.",
  action: "Dechreuwch eto i wneud eich cais.",
  linkText: "Dechrau eto"
};

/**
 * Issue a token to every response and require it on every unsafe request.
 *
 * Must be mounted AFTER the session and AFTER every body parser: the token arrives in the request body,
 * and a request whose body has not been parsed yet looks exactly like a request that sent no token.
 */
export function csrfProtection(): RequestHandler {
  assertMirroredCopy("session-expired", { en, cy });

  return (req: Request, res: Response, next: NextFunction) => {
    // Read on every request, including the safe ones — this is what puts the token on the page that
    // will later submit it.
    const expected = issueToken(req.session);
    res.locals.csrfToken = expected;

    if (SAFE_METHODS.has(req.method)) {
      next();
      return;
    }

    const submitted = submittedToken(req);
    if (matches(expected, submitted)) {
      next();
      return;
    }
    recordSecurityEvent({ name: "csrf-refused", reason: submitted === undefined ? "missing-token" : "wrong-token" }, req.route?.path);

    // 403 and a page, not a redirect: a redirect to the start would silently discard whatever the
    // applicant just filled in, and would tell an attacker's page nothing either way. The far more
    // common cause is an expired session or a form left open in a second tab, so the page says so.
    // The token is already on `res.locals`, so the "Start again" form on this page carries a valid one
    // even though the request that reached here did not.
    const copy = localeCopy({ en, cy }, res);
    res.status(403).render("session-expired", { ...copy, startAgainPath: START_AGAIN_PATH });
  };
}

/** This session's token, minted on first sight of the session. */
function issueToken(session: Session): string {
  const store = session as CsrfSession;
  // `??=` so a token is stable for the life of the session: reissuing per request would invalidate the
  // form on any page the applicant left open, including the back button.
  store.csrfToken ??= randomBytes(TOKEN_BYTES).toString("base64url");
  return store.csrfToken;
}

/**
 * The token this request offers, from the body or the header.
 *
 * `req.body` may hold anything — it is parsed from what was posted — so the value is only accepted when
 * it is a string. An array of two tokens, which is what `_csrf` posted twice produces, is not one.
 */
function submittedToken(req: Request): string | undefined {
  const fromBody = (req.body as Record<string, unknown> | undefined)?.[CSRF_FIELD];
  if (typeof fromBody === "string") return fromBody;

  const fromHeader = req.get(CSRF_HEADER);
  return typeof fromHeader === "string" ? fromHeader : undefined;
}

/**
 * Compare in constant time, without leaking the expected length.
 *
 * `timingSafeEqual` throws on unequal lengths, which would itself be a length oracle, so the lengths
 * are checked first — and because both values are the same fixed-size encoding, an unequal length is
 * already a mismatch rather than a near miss.
 *
 * The lengths compared are the BUFFERS', not the strings'. `String.length` counts UTF-16 code units
 * while `Buffer.from` encodes UTF-8, so a submitted token of the right character count carrying one
 * multibyte character passed a string-length check and then threw `ERR_CRYPTO_TIMING_SAFE_EQUAL_LENGTH`
 * inside the middleware — a 500 "there is a problem" page, from any client that asked for one, instead
 * of the localised 403 this module exists to render.
 */
function matches(expected: string, submitted: string | undefined): boolean {
  if (!submitted) return false;

  const offered = Buffer.from(submitted);
  const wanted = Buffer.from(expected);

  return offered.length === wanted.length && timingSafeEqual(offered, wanted);
}

/** The session, with the token this module keeps on it. */
interface CsrfSession extends Session {
  csrfToken?: string;
}
