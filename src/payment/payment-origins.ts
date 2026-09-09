/**
 * Where a payment is allowed to take the browser, as a CSP `form-action` source list.
 *
 * `POST /pay` answers `303` to the `next_url` the API returned, which is a card page on somebody else's
 * domain. Chrome checks `form-action` against every hop of a form navigation's redirect chain — including
 * a redirect the SERVER chose — so a CSP of `form-action 'self'` blocks the hand-over with no server-side
 * trace at all: the applicant presses "Continue to payment", the browser logs a console error nobody is
 * reading, and the fee page re-renders as if the button did nothing. An e2e test in a real browser is the
 * only thing that catches it, which is why this exists at the same time as one.
 *
 * The card page's origin is not this app's to know — `deed-poll-api` owns Fees & Pay (plan 01 decision 4)
 * and decides `next_url` — so it is configuration. It defaults to the API's own origin, which is where
 * the mock serves its stand-in card page from, so `yarn dev` and the e2e suite need no configuring. A
 * real environment sets `PAYMENT_REDIRECT_ORIGINS` to GOV.UK Pay's origin; that is item 12 in
 * `docs/external-dependencies.md`.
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

  // A scheme-less entry — `card.payments.service.gov.uk`, or a wildcard host — is not a URL, so it is
  // dropped. Silence there is the whole failure this module exists to prevent: every entry dropped falls
  // back to the API's origin below, and the CSP then names the wrong host with nothing to show for it but
  // a console error in the applicant's browser. Say so, naming the entries, while the pod is still booting.
  if (configured.length < entries.length) {
    const rejected = entries.filter((entry) => originOf(entry) === undefined);
    console.error(`${ORIGINS_ENV}: ignoring ${rejected.length} entry/entries that are not absolute URLs: ${rejected.join(", ")}`);
  }

  if (configured.length > 0) return configured;

  if (entries.length > 0) {
    console.error(`${ORIGINS_ENV} is set but yielded no usable origin — falling back to the deed-poll-api origin, which will block the payment hand-over`);
  }

  const fallback = originOf(apiConfig().baseUrl);

  // An unusable base URL yields no sources rather than throwing. The CSP is then `form-action 'self'`,
  // which breaks payment — but a service that starts and cannot take a payment is recoverable, and one
  // that will not start at all because of a malformed environment variable is an outage.
  return fallback ? [fallback] : [];
}

function originOf(value: string): string | undefined {
  if (value === "") return undefined;

  try {
    return new URL(value).origin;
  } catch {
    return undefined;
  }
}
