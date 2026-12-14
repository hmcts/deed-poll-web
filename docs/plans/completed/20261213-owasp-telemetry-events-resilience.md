# Plan: telemetry redaction, security events and failure handling (OWASP D3, D4, D5 and low items)

## Overview

Status: done (2026-12-14), pending Steve's pre-merge secret-length check.

These are the remaining code findings from the OWASP Top 10:2025 assessment of deed-poll-web (2026-12-13, revised after
a Copilot review). D1 (the upload gate, #132) and D2 (start-again session, #131) are separate.

- **D3:** query strings reach telemetry.
  - `libs/cloud-native-platform/src/monitoring/monitoring-middleware.ts` sends `url: req.url` for every request,
    including `/oauth2/callback?code=…&state=…`.
  - App Insights' automatic request, dependency and console collection may record the same
    (`monitoring-service.ts`: `setAutoCollectRequests`, `setAutoCollectDependencies`, `setAutoCollectConsole`).
  - PKCE and the state check limit what a leaked code is worth, so this is unnecessary collection, not takeover.
- **D4:** the web app logs no security or business events of its own. Nothing is logged for successful sign-in,
  sign-out, timeout, CSRF refusal, rate-limit refusal, payment start or submission.
- **D5:** failure handling.
  - `src/server.ts` has no `unhandledRejection` or `uncaughtException` handler.
  - `getRedisClient` in `src/app.ts` uses only `{ url }`: no offline-queue limit, no reconnect strategy and no command
    timeout. A Redis outage queues requests rather than failing them.
  - Shutdown has no idle-connection teardown and no hard deadline in production.
  - `libs/express-govuk-starter/src/govuk-frontend/error-handler.ts` makes every error a 500 and has no `headersSent`
    guard.
- **Low items:**
  - `.github/osv-scanner.toml` ignores GHSA-g9mf-h72j-4rw9 (undici below 7.18.2), but the lockfile has undici
    `^7.19.0`, so the entry is stale.
  - `src/security/session.ts` rejects only an empty secret and two published placeholders.
  - `configureHelmet` (`src/app.ts:62`) always allows `https://*.googletagmanager.com` in the CSP, because
    `enableGoogleTagManager` defaults to true. `config/production.json` sets `gtm.enabled: true`, but the chart sets no
    `GTM_CONTAINER_ID`, so no container ever loads.

Decisions (Aspen, 2026-12-13, on Steve's instruction to carry on with the OWASP work). **Implement them; do not
revisit.**

1. **Redaction ports admin's span processor.** deed-poll-admin has
   `libs/cloud-native-platform/src/monitoring/query-redacting-span-processor.ts`, with its test, wired in its
   `monitoring-service.ts`.
   - Port it, adapting only what web's lib needs. `addTelemetryProcessor` is a no-op in applicationinsights 3.x
     (this repo pins 3.17.1), so a span processor is the only hook that covers automatic collection.
   - Read admin's copy from the clone at
     `/Users/steve.newman/Documents/GitHub/deed-poll-admin-workspace/cft-workspace/deed-poll-admin` (`git show
     origin/master:<path>`). Do not modify that clone.
   - The custom `trackRequest` sends the path only, never the query string.
2. **Security events carry no personal data.**
   - No IDAM uid, email, name, IP address, draft id, payment id, session id, token or file name.
   - Each event is one line, emitted through a single small function in `src/` (not `console.*` scattered around).
   - Each line carries:
     - a fixed event name (`sign-in`, `sign-in-refused`, `sign-out`, `session-timeout`, `csrf-refused`,
       `rate-limited`, `payment-started`, `submitted`, `submission-refused`);
     - an outcome or reason from a fixed set;
     - the request's route name (`req.route?.path`, or the matched page id), never the raw URL.
   - App Insights already correlates a line with its request through the operation id, so no new correlation header
     is added, and nothing is added to the api call.
   - Use `trackEvent` if the monitoring service is reachable from `src/` without a new global. Otherwise emit a
     structured `console.info` line, which automatic console collection already ships. Choose whichever needs less
     new plumbing, and say which in the Done-as note.
3. **Failure handling fails fast and exits cleanly.**
   - **Redis client:**
     - `disableOfflineQueue: true`, so a command during an outage errors at once;
     - a `socket.reconnectStrategy` with capped exponential backoff;
     - a connect timeout.
     A failed session read must still end in the existing error path, never in an unauthenticated pass. The guarded
     store already passes the error on; keep that.
   - **Process handlers:** `unhandledRejection` and `uncaughtException` log a fixed message plus the error's name
     and message (no request data), then exit non-zero, so Kubernetes restarts the pod.
   - **Shutdown:** on SIGTERM, stop accepting connections, call `closeIdleConnections()`, and exit after a hard
     deadline of 10 s in every environment. The existing 1 s non-production exit stays.
   - **Error handler:**
     - honour an error's numeric `status` or `statusCode` in 400 to 499 (for example a body-parser 400 or 413), and
       render the existing error page with that status;
     - keep 500 for everything else;
     - when `res.headersSent`, hand off to `next(err)` instead of rendering;
     - keep "no stack in production".
4. **Session secret length.**
   - In production, refuse to start when `SESSION_SECRET` is shorter than 32 characters, as well as the existing
     checks. The error message names the rule, never the value.
   - **Steve checks before merge** that `web-session-secret` is at least 32 characters in every deployed vault. This
     plan cannot read secrets.
5. **CSP:** pass `enableGoogleTagManager: gtm.enabled && containerId is non-empty`. Do not add a Permissions-Policy
   in this plan.
6. **Delete the stale OSV ignore** entry. If the file is then empty of entries, delete the file.

**Out of scope:** the trusted proxy hop count and the rate-limit store (they need the real ingress topology), Redis TLS
enforcement (it needs the deployed `REDIS_URL`), anonymous session writes, the GTM/CSP design beyond decision 5, any api
change.

## Context

Read first:
- **Monitoring:** `libs/cloud-native-platform/src/monitoring/monitoring-service.ts` and `monitoring-middleware.ts`,
  and admin's span processor.
- **Boot and wiring:** `src/server.ts`; `src/app.ts` (`getRedisClient`, the `configureHelmet` call, the middleware
  order).
- **Session:** `src/auth/guarded-session-store.ts` (how a store error reaches the request); `src/security/session.ts`
  (`assertUsableSecret`).
- **Where the events happen:**
  - `src/pages/oauth2/callback.ts`;
  - `src/pages/(account)/logout.ts`;
  - `src/auth/session-lifetime.ts` (`endAndLandOnTimedOut`, the slow-payer branch);
  - `src/security/csrf.ts` (the 403 at about line 85);
  - `src/security/rate-limit.ts` (the handler at about line 93);
  - `src/payment/pay-for-application.ts`;
  - `src/submission/submit-application.ts`, including the `unstored-evidence` refusal from #132.
- **Error handling and CSP:** `libs/express-govuk-starter/src/govuk-frontend/error-handler.ts`;
  `libs/express-govuk-starter/src/helmet/helmet-middleware.ts`; `config/default.json` and `config/production.json`
  (`gtm`).
- **Dependency scanning:** `.github/osv-scanner.toml`.

PR #131 (start-again session) may still be open, and it touches `src/auth/citizen-session.ts`, `start-again.ts`,
`guarded-session-store.ts` and the answer store. Avoid editing those files unless a decision requires it. If one must
change, keep the change minimal and note it.

## Acceptance criteria

- **Telemetry:**
  - A tracked request for `/oauth2/callback?code=x&state=y` carries no query string in its URL or properties.
  - The span processor strips query strings from server and client (dependency) spans: tests cover both kinds and a
    URL without a query string.
- **Events:** each event in decision 2 is emitted once on its path, with the fixed name and reason. A test per event
  asserts that the emitted payload contains none of the uid, email, IP, draft id, session id or token used in the test.
- **Redis:** the client is built with the decision 3 options; a test asserts them. A session-store error during a
  request still renders the error page and never treats the caller as signed in (existing test, or a new one if none).
- **Process:** the handlers are registered at start-up and exit non-zero. They are tested through an exported
  `installProcessHandlers` (or similar) with `process.exit` stubbed, not by crashing vitest.
- **Shutdown:** calls `closeIdleConnections` and exits by the deadline (tested with fake timers).
- **Error handler:**
  - an error with status 413 renders with 413;
  - an error with no status renders with 500;
  - a `headersSent` response calls `next(err)` and renders nothing;
  - production shows no stack.
- **Session secret:** a 31-character secret in production throws at start-up, and a 32-character one starts.
- **CSP:** with GTM disabled or with no container id, the CSP has no googletagmanager or google-analytics source. With
  both set, it has them as before.
- **OSV:** the stale ignore is gone.
- **Existing tests:** they pass, unless one asserts the old behaviour; in that case update it and say why.

## Constraints

- Run every `yarn` command in the **foreground**, never in the background, with a 600000 ms timeout. Never run two
  builds or test runs at once: before starting one, check `pgrep -fa 'turbo|vitest|tsc'` and wait if one is running.
- Do not start the dev servers, docker compose, Redis or Playwright.
- Do not read, print or log any secret. Do not run `az`, `kubectl` or anything that talks to Azure.
- Never log personal data, tokens, ids or request bodies. Comments say why, not what.
- Biome and TypeScript strict. No new dependency: OpenTelemetry types already come with applicationinsights. If the
  span processor needs a package not in the lockfile, stop and record it instead of adding it.
- Never write the literal word used as ralphex's failure signal in any prose, even to say something did not occur.

## Validation Commands

Run from this repository root, in the foreground, one at a time. Green after every task.

```bash
yarn install --immutable
yarn lint
yarn build
yarn test
git diff --check
```

`yarn test` transpiles without type-checking, so `yarn build` is the type check. Test counts must not drop; record
before and after in the Done-as note.

## Implementation Steps

### Task 1: Telemetry redaction (D3)

- [x] Port admin's query-redacting span processor and its test into web's `cloud-native-platform`, and register it in
  `monitoring-service.ts` as admin does.
- [x] Make `monitoring-middleware.ts` track the path only.
- [x] Tests as in the acceptance criteria.

Done as: `query-redacting-span-processor.ts` and `redact-url.ts` ported with their tests (the span test now covers a
server span, a client span, a span with no URL and a URL with no query); registered through `setAzureMonitorOptions`
before `start()`; the middleware's `trackRequest` sends `req.path`. Deviation: `@opentelemetry/sdk-trace-base` is
declared as a direct dependency at `2.11.0`, as admin does, because the processor's type and the test's tracer come
from it. It is the version the lockfile already resolved for applicationinsights, so no new package is installed;
`yarn.lock` gains one line in the workspace entry. Test counts: cloud-native-platform 128 → 141; every other workspace
unchanged (web 865).

### Task 2: Security events (D4)

- [x] Add the one event function and its fixed vocabulary.
- [x] Call it on each path in decision 2.
- [x] Tests per event, including the no-personal-data assertions.

Done as: `src/security/security-event.ts` exports `recordSecurityEvent(event, route)`. The event is a typed union,
so each name accepts only its own reasons. It writes one JSON `console.info` line (`securityEvent`, `reason`,
`route`), not `trackEvent`: web's App Insights default client is not reachable from `src/` (and, per Task 1's note,
not set under its `import *`), and automatic console collection already ships the line. The route is
`req.route?.path`. Middleware runs before routing, so CSRF, rate-limit and lifetime events log `unrouted`, never the
raw URL. `submitPaidApplication` takes a session, not a request, so it names its one route
(`/payment-return/:draftId`) itself, and it emits at the decisive points, so a concurrent reload or an
already-referenced session logs no second submission. Reasons:
- sign-in: citizen / no-citizen-role
- sign-in-refused: cancelled / idam-error / code-exchange-failed / state-mismatch / no-flow / cookies-not-kept
- sign-out: requested
- session-timeout: idle-limit / absolute-limit / slow-payer-return / token-refused
- csrf-refused: missing-token / wrong-token
- rate-limited: posts / page-views
- payment-started: handed-over / already-paid (check-answers and `/pay`)
- submitted: api-accepted
- submission-refused: unstored-evidence / payment-required / api-refused / api-unavailable / signed-out

Deviation: `endAndLandOnTimedOut` gains a required `reason` argument. Two existing tests (`journey-page.test.ts`,
`check-answers.test.ts`) asserted the old two-argument call, so they now expect `"token-refused"`. New
`sign-out.test.ts`, as there was none. None of PR #131's files were touched. Test counts: web 865 → 905; every other
workspace unchanged (cloud-native-platform 141).

### Task 3: Failure handling (D5)

- [x] Redis client options, process handlers, shutdown deadline, and the error handler's status and `headersSent`
  handling.
- [x] Tests as in the acceptance criteria.

Done as: `src/security/redis-client.ts` builds the client's options (`disableOfflineQueue`, a 5 s connect timeout, a
reconnect backoff of 100 ms doubling to a 5 s cap) and `app.ts` passes them to `createClient`. It also sets a 5 s
command timeout, which the decision does not list but the D5 finding does: without it a connected but unresponsive
Redis still hangs a request. New `src/auth/session-store-outage.test.ts` drives express-session, the guarded store
(whose client rejects) and `requireCitizen` through supertest. A request with a valid session cookie gets the 500
error page: it is not redirected to sign in and does not reach the gated route. No existing test covered this, and the
guarded store itself is unchanged. `src/server-lifecycle.ts` exports `installProcessHandlers`, which logs a fixed
message with the error's name and message only, flushes telemetry (bounded at 2 s; added in review, because exiting
at once dropped the fault App Insights had batched) and exits 1, and `shutdownGracefully`, which calls `close` and then
`closeIdleConnections`, exits 0 once the server has closed, and otherwise exits 1 at 10 s in every environment. The
1 s non-production exit stays, and a second signal is ignored. `server.ts` now only wires them. The error handler keeps
an integer `status`/`statusCode` in 400 to 499, uses 500 for anything else (including a string status), passes to
`next(err)` once headers are sent, and still shows no message or stack in production. It had no test, so
`error-handler.test.ts` is new. Test counts: web 905 → 919, express-govuk-starter 134 → 145, every other workspace
unchanged.

### Task 4: Low items, docs and the final gate

- [x] Session secret length; CSP GTM flag; delete the OSV ignore.
- [x] Update any `CLAUDE.md` or docs line these change (for example a description of what telemetry records, or of
  start-up checks).
- [x] Final gate: run the full validation commands. Write a "Done as" note per task: test counts before and after, and
  any deviation. List for Steve:
  - the secret-length check to do before merge (decision 4);
  - whether events went through `trackEvent` or console;
  - which Kubernetes `terminationGracePeriodSeconds` the 10 s deadline assumes.

Done as: `assertUsableSecret` in `src/security/session.ts` also refuses a production secret shorter than 32 characters,
with a message naming the rule and not the value; the existing tests' secret is already 32 characters. New
`src/analytics/google-tag-manager.ts` exports `isGoogleTagManagerOn`, the same `enabled and containerId` test the GTM
snippets make, and `app.ts` passes it as `enableGoogleTagManager`. Its test drives `configureHelmet` through supertest
and checks the CSP has no Google origin when GTM is disabled or has no container id, and has them as before when both
are set. `.github/osv-scanner.toml` is deleted: its one entry was stale (the lockfile resolves undici 7.30.1), so the
file was left empty. Docs: the session-secret lines in `DEPLOYMENT.md`, `external-dependencies.md` and the
infrastructure-engineer agent; the CSP bullet in `ARCHITECTURE.md`; a telemetry, events and shutdown paragraph under
`DEPLOYMENT.md`'s Monitoring; and the `osv-scanner.toml` mentions in `PIPELINES.md` and `.github/scripts/README.md`.
`CLAUDE.md` needed no change. Final gate: `yarn install --immutable`, `yarn lint`, `yarn build`, `yarn test` and
`git diff --check` all pass. Test counts: web 919 → 928; express-govuk-starter 145, cloud-native-platform 141,
deed-poll-journey 319, deed-poll-api-client 163, simple-router 43, express-session-postgres 40,
express-session-redis 7, all unchanged. Across the plan: web 865 → 928, cloud-native-platform 128 → 141,
express-govuk-starter 134 → 145.

For Steve:
- Before merge, check that `web-session-secret` is at least 32 characters in every deployed vault (AAT, preview, and
  production when it exists). A shorter one now stops the pod at boot (decision 4).
- Events go through a structured `console.info` line, not `trackEvent` (see Task 2's note).
- The 10 s shutdown deadline assumes `terminationGracePeriodSeconds` is above 10. This chart's values set none, so it is
  whatever the HMCTS `nodejs` chart renders, or Kubernetes' default of 30. I could not check the rendered chart here.
