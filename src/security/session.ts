/**
 * The session cookie and the lifetime of a part-finished application.
 *
 * Journey answers live in the session until submission (plan 01 decision 1), so this cookie is the
 * only thing standing between a shared or stolen browser and someone else's name, address and date of
 * birth. The settings are therefore stated here explicitly rather than inherited from
 * `@hmcts-cft/express-session-redis`, whose defaults are a four-hour session and no `sameSite` at all.
 */
import type { SessionOptions } from "express-session";

/**
 * 24 minutes idle, matching the captured service — `.business_context/MoJ_forms/journey-map.md` §1
 * records `data-minutes-idle-timeout="24"` on every page's timeout dialogue.
 *
 * Rolling, so the clock is measured from the last request rather than from sign-in: an applicant
 * working steadily through 25 pages is never timed out mid-journey, and one who walks away loses their
 * answers 24 minutes later. For a visitor not signed in it is also the store's TTL; a signed-in record is kept to the
 * absolute limit instead, and `auth/session-lifetime.ts` ends it after 24 idle minutes (`sessionStoreTtl`).
 */
export const IDLE_TIMEOUT_MINUTES = 24;

/**
 * The longest a sign-in lasts however active the citizen (plan `docs/plans/20261201-citizen-sign-in.md`, decision 5),
 * and so the cookie's lifetime. Since sign-in, the idle limit is decided from the session's own timestamps by
 * `auth/session-lifetime.ts`, not by the cookie or the record expiring: a session that simply vanished after 24 idle
 * minutes could not be ended at IDAM (ADR-0012). The token's expiry usually comes sooner.
 */
export const ABSOLUTE_TIMEOUT_HOURS = 8;

/**
 * Secrets that are published in this repository, so a deployment that reaches production still
 * carrying one is signing session cookies with a key anybody can read.
 */
const PUBLISHED_SECRETS = new Set(["session-secret", "default-secret-change-in-production"]);

/** A shorter key can be guessed offline from one signed cookie (OWASP A04, plan 20261213 decision 4). */
const MIN_SECRET_LENGTH = 32;

/**
 * Session options for `expressSessionRedis`.
 *
 * The whole `cookie` object is given, not the parts that differ: the lib shallow-merges what it is
 * handed over its own defaults, so a partial `cookie` would silently drop `httpOnly` rather than
 * extend it.
 */
export function sessionSettings(secret: string, isProduction = process.env.NODE_ENV === "production"): SessionOptions {
  assertUsableSecret(secret, isProduction);

  return {
    secret,
    name: sessionCookieName(isProduction),
    resave: false,
    // Nothing is stored for a session no middleware has written to. In practice `csrf.ts` mints a token
    // on the FIRST request of every visit, including a GET — it has to, because that is what puts the
    // token on the page that will later submit it — so a record and a cookie do exist from the first page
    // view. What this setting still buys is that the record holds only that token until an answer is
    // given: no journey state, and so no personal data, for a visitor who reads the start page and leaves.
    saveUninitialized: false,
    rolling: true,
    cookie: {
      // Not readable by script, so an injected script cannot lift the session id even if the CSP fails.
      httpOnly: true,
      // HTTPS only in a deployed environment. Left off locally because `yarn dev` serves plain HTTP,
      // and a `secure` cookie there is never sent back — every page would be a new session.
      secure: isProduction,
      // `lax` rather than `strict`: the applicant returns from the payment provider by a cross-site
      // GET redirect, and a `strict` cookie is withheld on exactly that request, which would lose the
      // journey at the point of coming back to be told whether they had paid. `lax` still withholds
      // the cookie from cross-site POSTs, which is the CSRF-relevant half — and the CSRF token in
      // `csrf.ts` is what actually enforces that, since `sameSite` is a browser courtesy.
      sameSite: "lax",
      path: "/",
      maxAge: ABSOLUTE_TIMEOUT_HOURS * 60 * 60 * 1000
    }
  };
}

/**
 * `__Host-` in a deployed environment (Birch's review, P1-8): the browser then refuses the cookie unless it is
 * `secure`, `path=/` and set without a `domain`, so a sibling host under `platform.hmcts.net`, which is not a public
 * suffix, cannot plant one. That matters now a session is a signed-in account: a planted session would put the
 * victim's answers into someone else's application. Not locally, where `yarn dev` is plain http and a `__Host-`
 * cookie would never be set. Both names are declared essential in the cookie manifest (`assets/js/index.ts`, `app.ts`)
 * and excluded in Front Door's WAF policy.
 */
export function sessionCookieName(isProduction = process.env.NODE_ENV === "production"): string {
  return isProduction ? "__Host-connect.sid" : "connect.sid";
}

/**
 * Refuse to start a deployed service whose session secret is one of the placeholders in this repo, or too short.
 *
 * A thrown error at boot is a failed deployment, which is noisy and recoverable. The alternative is a
 * service that runs perfectly while every session cookie it issues can be forged.
 */
function assertUsableSecret(secret: string, isProduction: boolean): void {
  if (!isProduction) return;

  if (!secret || PUBLISHED_SECRETS.has(secret)) {
    throw new Error("SESSION_SECRET is not set: the session cookie would be signed with a secret published in this repository");
  }

  if (secret.length < MIN_SECRET_LENGTH) {
    throw new Error(`SESSION_SECRET is too short: it must be at least ${MIN_SECRET_LENGTH} characters`);
  }
}
