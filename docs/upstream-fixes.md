# Fixes that belong upstream in `hmcts/expressjs-monorepo-template`

This repo was scaffolded from
[`hmcts/expressjs-monorepo-template`](https://github.com/hmcts/expressjs-monorepo-template) and carries
its `libs/@hmcts-cft/*` packages as workspace copies. **Those copies are replaced when the repo is
re-scaffolded**, so a fix applied only here is lost without warning — the symptom returns and the commit
that fixed it is still in the history, which is the worst way to lose a fix.

Every change made to a `@hmcts-cft/*` lib is therefore recorded here, with enough detail to raise the
upstream PR from this file alone. Delete a row once it is merged upstream and the version carried here
includes it.

## `@hmcts-cft/express-govuk-starter`

### `configureHelmet` had no way to allow a cross-origin `form-action`

**Raised by:** plan 01 task 10 — the end-to-end journey test, which is what found it. Every unit and
HTTP-level test of the payment hand-over passed; only a real browser refuses the redirect.

**The defect.** `configureHelmet` set no `formAction` directive, so helmet's default of `form-action
'self'` applied. Chrome enforces `form-action` against **every hop of a form navigation's redirect
chain**, including a `303` chosen by the server and including same-origin intermediate hops. A service
that hands the browser to a payment provider or an identity provider from a POST is therefore blocked,
and blocked invisibly: there is no server-side trace at all, the console message names the form's own
action URL rather than the redirect that was refused, and the page simply re-renders as though the button
did nothing. A template whose only documented journey is an internal form cannot notice this.

**The change.** `SecurityOptions` gains `formActionSources?: string[]`, and the directives gain
`formAction: ["'self'", ...formActionSources]`. `'self'` is always first, so naming a third party can
never stop the app's own forms working, and the directive is now set explicitly rather than inherited —
the inherited default is right for a service that never posts off-site and silently wrong for one that
does.

**Files:** `libs/express-govuk-starter/src/helmet/helmet-middleware.ts`, and two cases in
`helmet-middleware.test.ts`.

**Consumed by:** `src/app.ts`, from `src/payment/payment-origins.ts`.

**Worth suggesting alongside the PR:** the template's own e2e suite would not have caught this, because
the onboarding example never leaves the app. A note in the template's security docs — that a service
posting off-site must set `formActionSources` — is the cheaper half of the fix.

### The CSP allowed `'unsafe-inline'` for styles, and four templates relied on it

**Raised by:** plan 01 task 11.

**The defect.** `styleSrc` was `["'self'", "'unsafe-inline'"]` in every environment. Inline style is how an
injected element hides itself, covers the page, or moves a real button underneath a decoy, so a policy
that allows it gives up a large part of what a CSP is for — and it was allowed unconditionally, not as a
development concession. Four of the template's own templates depended on it, which is why nobody had
noticed: `errors/500.njk` styled a `<pre>`, `components/body-start-analytics.njk` used Google's
`style="display:none;visibility:hidden"` on the GTM noscript frame, and `cookies/views/cookie-banner.njk`
hid both confirmation messages with `style="display: none;"`.

**The change.** `styleSrc` becomes `["'self'"]`, with `'unsafe-inline'` added back only when
`isDevelopment` — the Vite dev client injects hot-reloaded CSS as `<style>` elements it creates at
runtime, and those cannot carry a nonce. The three templates lose their style attributes: the `<pre>`
takes `govuk-body-s govuk-!-padding-3`, and both hidden elements take the `hidden` attribute.

Consuming apps should pass `isDevelopment` as **"is the Vite middleware serving assets"** rather than
letting it default to `NODE_ENV !== "production"`, so that a `dev:nowatch` run — and any e2e suite built
on one — exercises the same policy a deployed environment gets. `src/app.ts` does this.

**Files:** `libs/express-govuk-starter/src/helmet/helmet-middleware.ts` and two cases in
`helmet-middleware.test.ts`; `views/errors/500.njk`; `views/components/body-start-analytics.njk`;
`cookies/views/cookie-banner.njk`.

### The cookie banner's confirmation message could never appear

**Raised by:** plan 01 task 11, while removing inline styles. Found by reading, not by a failing test —
the template's own e2e suite checks that the banner disappears, not that the confirmation appears.

**The defect.** `cookie-banner.njk` hid both confirmation messages with `style="display: none;"`, and
`@hmcts/cookie-manager` reveals one by setting `element.hidden = false`
(`CookieBannerHandler._clickEventHandler`). An inline `display: none` beats the `hidden` attribute's
user-agent rule, so the message stayed invisible: pressing "Accept analytics cookies" left the banner
looking unchanged until the page was navigated.

**The change.** `hidden` instead of the style attribute, which the cookie manager then clears. Fixes the
CSP problem and the behaviour at once.

**Files:** `libs/express-govuk-starter/src/cookies/views/cookie-banner.njk`.

### The GTM bootstrap carried no nonce, so analytics was refused by the app's own CSP

**Raised by:** plan 01 task 11.

**The defect.** `configureNonce` mints a per-request nonce and `scriptSrc` includes it, but **no template
used it**. The nonce was therefore decorative, and the one inline script the template ships — the GTM
bootstrap in `components/head-analytics.njk` — was refused by the very policy the same lib sets. A
refused inline script logs to the browser console and nowhere else, so a service could ship believing it
had analytics.

Both GTM snippets were also gated on `gtm.containerId` alone, while the shipped `default.json` carries a
placeholder id (`GTM-XXXXXX`) with `enabled: false`. Adding the nonce without touching the gate would
have made every environment that never configured analytics start loading it.

**The change.** `nonce="{{ cspNonce }}"` on the inline script, and both snippets gated on
`gtm.enabled and gtm.containerId`.

**Files:** `libs/express-govuk-starter/src/govuk-frontend/views/components/head-analytics.njk`,
`.../body-start-analytics.njk`.

**Not changed, but worth raising in the same PR:** the Dynatrace block in `head-analytics.njk` reads
`dynatrace.dynatraceUrl`, while the config the template ships provides `dynatrace.url` — so the block
never renders, and there is no test that would notice. Its origin is also absent from `scriptSrc`, so
enabling it would be refused. Left exactly as found here rather than fixed on a guess about which of the
two names is intended.

## `@hmcts-cft/cloud-native-platform`

### `healthcheck` answered 200 for a DOWN check, so both Kubernetes probes were decorative

**Raised by:** the Jenkins cutover's code review. The cutover is what made it matter: `values.yaml` points
`readinessPath` and `livenessPath` at these two routes, so this is the first time the middleware's status
code decides whether a pod receives traffic.

**The defect.** `healthcheck-middleware.ts` returned `res.json(result).status(result.status === "UP" ? 200
: 503)`. `res.json()` flushes the response with whatever status code is current, so the `.status()` chained
after it is a no-op: a readiness result of `DOWN` still answered **200**. A pod whose Redis check fails
therefore stays `Ready` and keeps being sent requests it cannot serve, and a liveness failure never
restarts anything. The unit tests did not catch it because the mocked `res.status` and `res.json` both
`mockReturnThis()`, which makes either order pass — only a real Express response tells the two apart.

**The change.** `res.status(...).json(result)` on both routes, plus a test that records call order rather
than call arguments (`healthcheck-middleware.test.ts`, "should set the status code before sending the body").

**Consumed by:** `src/app.ts`. Worth passing on with the PR: fixing the status code alone is not safe for a
consumer that puts a dependency in `checks`, because `readinessChecks` defaults to `checks` and the
now-honest 503 reaches the **liveness** probe too — a cache blip then restarts a healthy process. This app
moved Redis to `readinessChecks` and left `checks` empty in the same change. The template's own example
should show that split, and the lib should arguably not default `readinessChecks` to `checks` at all.

## `@hmcts-cft/express-session-redis`

### The defaults are wrong for a service holding personal data — no change made here

**Raised by:** plan 01 task 11. Configured from the app rather than patched, because the lib takes
`sessionOptions` and every one of these is reachable that way — `src/security/session.ts`.
Recorded because the DEFAULT is what most services will ship.

Three defaults worth changing upstream:

1. **No `sameSite` at all.** The cookie relies on whatever the browser defaults to. `lax` should be the
   default; a service that hands the browser to a payment or identity provider and needs the cookie back
   on a cross-site GET cannot use `strict`, and nothing needs `none`.
2. **A four-hour `maxAge`, and no `rolling`.** Four hours is a long time for an unattended browser on a
   shared machine to still be able to resume someone's part-finished application, and without `rolling`
   the window runs from the first request rather than the last — so it is simultaneously too long for an
   abandoned session and able to expire under an active applicant.
3. **`secret` falls back to the string `"default-secret-change-in-production"`.** A deployment with
   `SESSION_SECRET` unset therefore boots happily and signs every session cookie with a key published in
   the template's own source. It should refuse to start when `NODE_ENV === "production"` and the secret is
   missing or is the fallback. `sessionSettings` in this app does exactly that; upstream it belongs in the
   lib, where every consumer gets it.

## Absent from the template altogether

Neither of these is a defect in a lib — there is no code to fix. They are gaps a service has to fill,
which means every service fills them differently or not at all, and both belong in the starter.

- **CSRF protection.** Nothing in the template checks a token, yet
  `libs/express-govuk-starter/src/cookies/views/cookie-preferences.njk` renders
  `<input type="hidden" name="_csrf" value="{{ csrfToken }}">` — a form field for a mechanism that does
  not exist, with `csrfToken` always undefined. That is worse than nothing, because it looks handled.
  `src/security/csrf.ts` is a ~90-line session-backed synchroniser token that would drop into the
  starter unchanged; the one thing it needs from the app is a body parser mounted before it, which is why
  `src/security/parse-multipart.ts` exists.
- **Rate limiting.** No limiter, and no guidance. `src/security/rate-limit.ts` carries two
  limits — a tight one on unsafe methods, and a loose one on page views — renders a bilingual page rather
  than the library's plain-text sentence, and documents that the in-memory store is per-pod. The page-view
  limit is the part worth upstreaming the reasoning for, not just the code: a session-backed CSRF token is
  minted on the first GET, so `saveUninitialized: false` does not stop an anonymous visitor from costing a
  session record, and any template service with a session and no login has that ceiling unbounded.
