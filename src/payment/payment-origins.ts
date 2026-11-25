/**
 * Where a payment is allowed to take the browser — as a CSP `form-action` source list, and as the
 * server-side check on the destination the API hands back.
 *
 * Both come from this one module on purpose. Two lists would drift, and the failure when they do is
 * silent in the direction that matters: a destination permitted by the redirect check but missing from
 * the CSP merely breaks, while one permitted by the CSP and unchecked on the server is an open redirect.
 *
 * `POST /pay` answers `303` to the `next_url` the API returned, which is a card page on somebody else's
 * domain. Chrome checks `form-action` against every hop of a form navigation's redirect chain — including
 * a redirect the SERVER chose — so a CSP of `form-action 'self'` blocks the hand-over with no server-side
 * trace at all: the applicant presses "Continue to payment", the browser logs a console error nobody is
 * reading, and the fee page re-renders as if the button did nothing. An e2e test in a real browser is the
 * only thing that catches it, which is why this exists at the same time as one.
 *
 * The card page's origin is not this app's to know — `deed-poll-api` owns Fees & Pay (plan 01 decision 4)
 * and decides `next_url` — so it is configuration. A real environment sets `PAYMENT_REDIRECT_ORIGINS` to
 * GOV.UK Pay's origin; that is item 12 in `docs/external-dependencies.md` and is still owed.
 *
 * **Outside production only**, an absent value falls back to the API's own origin, which is where the mock
 * serves its stand-in card page from — so `yarn dev` and the e2e suite need no configuring. In a deployed
 * environment there is no fallback at all: see the note at the end of `paymentRedirectOrigins`, and plan
 * decision 11, which reversed the earlier policy once this list started authorising redirects as well as
 * feeding a CSP.
 *
 * Origins only, never paths: `form-action` matches by origin, and a value with a path in it would be a
 * misleading record of what is actually permitted.
 */
import { apiConfig } from "../api/deed-poll-api.js";

const ORIGINS_ENV = "PAYMENT_REDIRECT_ORIGINS";

export function paymentRedirectOrigins(): string[] {
  const entries = (process.env[ORIGINS_ENV] ?? "")
    .split(",")
    .map((entry) => entry.trim())
    .filter((entry) => entry !== "");
  const configured = entries.map(originOf).filter((origin): origin is string => origin !== undefined);

  // A scheme-less entry — `card.payments.service.gov.uk` — or a wildcard host is dropped. Silence there
  // is the whole failure this module exists to prevent: every entry dropped falls back to the API's
  // origin below, and the CSP then names the wrong host with nothing to show for it but a console error
  // in the applicant's browser. Say so, naming the entries, while the pod is still booting.
  if (configured.length < entries.length) {
    const rejected = entries.filter((entry) => originOf(entry) === undefined);
    console.error(
      `${ORIGINS_ENV}: ignoring ${rejected.length} entry/entries that are not usable origins — each must be an absolute URL with a literal host, so a scheme is required and a wildcard is not allowed: ${rejected.join(", ")}`
    );
  }

  if (configured.length > 0) return configured;

  // Set and unusable, in a deployed environment, is a configuration error rather than a state to degrade
  // from — and this is where plan decision 11 deliberately supersedes the earlier "recoverable" policy.
  // The old behaviour fell back to the API's own origin, which was defensible while this list only fed a
  // CSP; now that the same list authorises an external redirect, quietly substituting a different origin
  // is a permissive security decision taken on behalf of whoever typed the value wrong.
  if (entries.length > 0 && isProduction()) {
    throw new Error(
      `${ORIGINS_ENV} is set but yielded no usable origin. Each entry must be an absolute URL with a literal host — no scheme-less values, no wildcards.`
    );
  }

  if (isProduction()) {
    // Absent, deployed. No fallback: an empty list means the CSP is `form-action 'self'` and
    // `approvePaymentRedirect` refuses every destination, so payment fails safely and loudly instead of
    // being handed to whatever origin the API happens to return.
    //
    // NOT a startup failure, and that is deliberate rather than an oversight: the real GOV.UK Pay origins
    // are item 12 of `docs/external-dependencies.md`, owned per environment by the Fees & Pay team, and
    // nobody has supplied them. Refusing to boot without them would take the whole service down to
    // protect a payment leg that cannot work yet. Make this throw once they are charted.
    console.error(`${ORIGINS_ENV} is not set. No payment hand-over will be permitted — see item 12 in docs/external-dependencies.md.`);

    return [];
  }

  // Development and the e2e suite only. The mock serves its stand-in card page from the API's own origin,
  // so this is what lets `yarn dev` and `yarn test:e2e` walk a payment with nothing configured.
  const fallback = originOf(apiConfig().baseUrl);
  if (fallback)
    console.error(
      `${ORIGINS_ENV} is not set — falling back to the deed-poll-api origin, which is where the local mock serves its card page. Never applied outside development.`
    );

  return fallback ? [fallback] : [];
}

function isProduction(): boolean {
  return process.env.NODE_ENV === "production";
}

/**
 * May the browser be sent to this destination?
 *
 * The CSP is not a substitute for this check, and the two answer different questions. `form-action`
 * asks the *browser* to refuse a hand-over, which means an older or non-conforming browser is the only
 * thing standing between a bad `next_url` and the applicant — and it leaves no server-side trace when
 * it does refuse. This asks the same question before the `303` is written, on the same origin list, so
 * a destination this app would not permit is never offered to any browser at all.
 *
 * The threat is not hypothetical bad faith at the API. A `next_url` is a URL from a system integrating
 * with a third-party payment provider: a misconfigured GOV.UK Pay account, a copied environment value
 * or a compromised dependency at either end all produce a plausible-looking URL that sends an applicant
 * mid-payment somewhere they will type card details.
 *
 * Answers the origin as well as the verdict so a caller can log which one it refused. Pure: the log
 * belongs to the caller, because a predicate with a side effect cannot be used in a test's assertion.
 */
export function approvePaymentRedirect(candidate: string, approved: readonly string[] = paymentRedirectOrigins()): RedirectApproval {
  let url: URL;
  try {
    url = new URL(candidate);
  } catch {
    // A relative path, an empty string, or `javascript:`-adjacent nonsense. `res.redirect` would treat a
    // relative value as a path on this app, which is not a payment.
    return { ok: false, origin: null };
  }

  // Origin, never a prefix. `startsWith` on a configured origin is the classic hole here:
  // `https://card.payments.service.gov.uk.evil.example` starts with the approved string and is a
  // different site. `URL.origin` is scheme, host and port, and nothing else.
  if (!approved.includes(url.origin)) return { ok: false, origin: url.origin };

  if (url.protocol === "https:") return { ok: true };

  // http is tolerated for exactly one thing: the mock's stand-in card page on loopback during local
  // development and the e2e run. Any other http destination is refused even when configured, and in
  // production loopback is refused too — a card page reachable over http is one an attacker on the
  // path can rewrite.
  return isLocalMockOrigin(url) ? { ok: true } : { ok: false, origin: url.origin };
}

function isLocalMockOrigin(url: URL): boolean {
  if (process.env.NODE_ENV === "production") return false;

  return url.hostname === "localhost" || url.hostname === "127.0.0.1" || url.hostname === "[::1]" || url.hostname === "::1";
}

/**
 * The origin of a configured entry, or nothing if it cannot be one.
 *
 * A wildcard host is rejected even though it parses. `https://*.payments.service.gov.uk` is a **legal
 * CSP source expression** and an operator may well write one, but `*` is also a legal hostname
 * character, so `new URL` accepts it and hands back an origin. That splits the two consumers of this
 * list in the worst possible direction: the CSP would permit the whole subtree, while the server-side
 * check compares origins literally and would permit nothing — payment broken, with a log naming an
 * origin that looks entirely correct. Dropping it here means a wildcard fails loudly at boot, in one
 * place, with a message saying what to write instead.
 */
function originOf(value: string): string | undefined {
  if (value === "") return undefined;

  try {
    const url = new URL(value);

    return url.hostname.includes("*") ? undefined : url.origin;
  } catch {
    return undefined;
  }
}

/** The verdict, plus the origin that was refused so the caller can name it in a log. */
export type RedirectApproval = { ok: true } | { ok: false; origin: string | null };
