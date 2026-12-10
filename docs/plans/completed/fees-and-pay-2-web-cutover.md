> **Superseded** by [`../20261210-govuk-pay-cutover.md`](../20261210-govuk-pay-cutover.md) (2026-12-10): payments now go to GOV.UK Pay directly from `deed-poll-api`, the citizen is signed in, and the citizen pays before the application is submitted. Kept for its history only.

# Fees & Pay 2 — cut the citizen web journey over to the real API

## Overview

Replace the in-memory `deed-poll-api` mock as the deployed payment dependency while preserving the browser
journey already built in plan 01: show the API-resolved fee, redirect to GOV.UK Pay, return without trusting
query parameters, hold while status is unresolved, allow retry after an unpaid terminal outcome, and show
confirmation only after the API says payment succeeded.

This is not a direct Fees & Pay integration. The backend plan
[`deed-poll-api/docs/plans/fees-and-pay-1-ways-to-pay-card.md`](../../../deed-poll-api/docs/plans/fees-and-pay-1-ways-to-pay-card.md)
owns Fee Register, Ways2Pay, GOV.UK Pay credentials, payment references, callbacks and reconciliation. This
repo owns the anonymous applicant's browser and authenticates only to `deed-poll-api`.

## Dependencies

Do not start the deployed cutover until the backend plan has:

- published the `/citizen/**` OpenAPI contract;
- accepted and secured the exact registered `deed_poll_web` inbound S2S name;
- implemented draft, submit, fee, create-payment and payment-status operations;
- supplied deterministic WireMock/mock fixtures for success, pending, terminal failure, retry and outage;
- confirmed the real API ingress/internal URL and the GOV.UK Pay redirect origins per environment.

Local contract-client work may start earlier against a pinned published draft, but it must not invent shapes
that the API has not accepted.

## Execution order — what can run before the API plan completes

This plan does not need to wait untouched for the whole backend plan, but it cannot run straight through.
Execute it in three phases and stop at each dependency boundary.

### Phase A: independent web foundations

These items can proceed while the API plan is still closing its stop gates:

- Task 0: register `deed_poll_web` with S2S and decide the payment-return application binding. Contract
  reconciliation itself waits for the API draft
- Task 1: build and unit-test the S2S token provider. Its HTTP integration test may use a local lease stub
- Task 3: centralise and harden redirect-origin validation and CSP against the existing mock
- Task 5: prepare chart variables, secret aliases and production startup validation, without switching the
  deployed API URL
- Keep the existing browser journey and mock-based E2E suite green throughout

Phase A must not change the deployed service from the mock to the real API, claim compatibility with an
unpublished API shape, or add a temporary second contract.

### Phase B: stable-contract integration

Start this phase only when `deed-poll-api` has committed a reviewed
`docs/openapi/deed-poll-api.json` covering the citizen application, fee and payment operations.

- Finish Task 0 by vendoring that document and recording its source commit
- Run Task 2 against the pinned document: update paths, wire schemas, error mapping and the local mock
- Run the contract-facing parts of Task 4 against the API's deterministic WireMock fixtures

If the API document changes incompatibly, update the pinned source commit and adapter in one reviewed change.
Do not make the web client accept both old and new shapes to bridge an unfinished backend.

### Phase C: real API cutover

Start this phase only when the backend plan has implemented and tested fee resolution, Service Request
creation, card attempts, persisted status, callbacks and reconciliation in a deployable environment.

- Finish Task 4 against the running API
- Complete Task 5 by setting the real `DEED_POLL_API_URL`
- Run Task 6, including AAT GOV.UK Pay sandbox evidence

The production cutover is blocked until Phase C. Completing Phase A or Phase B does not make the payment
integration deployable.

### Source material — read these, do not re-derive them

| What | Where |
|---|---|
| Existing browser flow | `src/payment/`, `src/pages/(payment)/` |
| Existing consumer adapter and mock | `libs/deed-poll-api-client/` |
| Existing end-to-end journeys | `e2e-tests/tests/deed-poll/` |
| Current architectural decisions | `CLAUDE.md`, `docs/ARCHITECTURE.md` |
| Backend implementation plan | `../deed-poll-api/docs/plans/fees-and-pay-1-ways-to-pay-card.md` |
| GOV.UK Pay hand-off behaviour | `../apps/payment/docs/how-to/integrate-from-a-service.md` |
| Node S2S precedent | `../apps/nfdiv/nfdiv-frontend/src/main/app/auth/service/get-service-auth-token.ts` |

## Decisions taken — implement these, do not revisit

1. **No direct Payment App client in this repo.** No fee code, fee amount configuration, `hmcts_org_id`,
   Payment App URL, GOV.UK Pay key, payment S2S identity or callback consumer belongs here.
2. **Use the API-published contract.** The hand-maintained `openapi.yaml` in this repo ceases to be the source
   of truth. Vendor `deed-poll-api/docs/openapi/deed-poll-api.json` and record its source commit so a breaking
   change is visible in review.
3. **Authenticate every real API call with S2S.** Mint a `deed_poll_web` token from
   `service-auth-provider-api`; never store a leased token as a static environment value.
4. **Do not copy the NFDIV token cache unchanged.** Its module-level token can be undefined during startup,
   refreshes only on a timer and logs asynchronously after a failed refresh. Provide an async token provider
   that single-flights refresh, honours expiry and returns an explicit adapter failure.
5. **The adapter still never throws for an operational failure.** Token minting, API timeouts, invalid
   responses and non-2xx statuses all become typed `ApiResult` failures. Programming/configuration errors may
   fail startup.
6. **No payment fact comes from the browser, but the application binding must outlive the card journey.**
   The return path carries no payment reference, amount or status and every outcome comes from the API.

   **Resolved 2026-09-21: a separate signed resume cookie, honoured only on the payment-return path.**
   Not a longer session. The reasoning, because it is not obvious and should not be re-litigated:

   - **The 24-minute session is a parity decision, not an oversight.** Every captured page carries
     `data-minutes-idle-timeout="24"` (`.business_context/MoJ_forms/journey-map.md:45`) and
     `session.test.ts` pins the number. `session.ts` also states the security reason: the session holds
     the applicant's name, address and date of birth, and this is an anonymous service where a shared
     library machine is a realistic setting. Extending the whole session to ~2h30 would leave that data
     retrievable in the browser for two and a half hours to buy a binding that needs one opaque id.
   - **The GOV.UK Pay window is 90 minutes** (`apps/payment/docs/explanation/govuk-pay-integration.md:88`)
     and an abandoned payment can sit unresolved for up to **30 more** — F&P's `status-payment-job` runs
     `*/30 * * * *` in production (`how-to/integrate-from-a-service.md:308`). So the binding has to span
     both, plus margin.
   - **Fees & Pay already prevents a second charge on one Service Request** — `ServiceRequestDomainServiceImpl`
     answers `302` to the return URL for an already-successful payment, cancels a stale one otherwise, and
     exposes `425`/`452`. **That protection is keyed on the Service Request, so it cannot see a second
     *application*.** A lost application id therefore does not risk a double charge for the same
     application; it risks a new application with its own Service Request, legitimately charged. Which is
     why the fix has to be here.
   - **No CFT service offers a pattern to copy, and that is a finding rather than a gap in the search.**
     `pcs-frontend` sets a Redis TTL of `5400`s — exactly the Pay window — with a 60-minute rolling
     cookie, and `nfdiv-frontend` a 21-minute rolling cookie
     (`maxAge: 1260000`); `probate-frontend` and `probate-caveats-frontend` likewise. **All of them have
     an IDAM citizen login**, so their session is not the binding: nfdiv's
     `BasePaymentCallbackGetController` re-reads the case, and a signed-out applicant signs in again and
     the case is in CCD with its payment attempts recorded on it. We are anonymous by decision 3, so a
     lost session is unrecoverable. (Note also that pcs's 90-minute TTL is undermined by its 60-minute
     cookie — the record outlives the cookie that reaches it. Ours cannot drift that way: `connect-redis`
     derives the TTL from `cookie.maxAge`.)

   **What "narrow" means, and it is the load-bearing part.** The cookie carries only the unguessable
   application id, and a resume restores **only `applicationId` and `reference`** onto the journey — never
   the answers. A cookie that rehydrated the journey would re-expose exactly the personal data the
   24-minute timeout exists to expire. Nothing is lost by this: a submitted application does not need its
   answers again, and `/confirmation` already renders without them (it omits the contact sentence when the
   email is absent). The id alone is also weak on its own — every API operation requires an S2S token, so
   the cookie is not a route into the data.

   Lifetime 2h30 (90 + 30 + 30 margin), expiry signed **into** the payload and checked server-side rather
   than trusted to the cookie's `maxAge`, `HttpOnly`, `Secure` outside development, `SameSite=Lax` so it
   survives the top-level GET back from the card page, and `Path` scoped to the return path so the browser
   does not send it anywhere else. Cleared once the API says `paid` — the one outcome with nothing left to
   resolve. A `not-paid` keeps it, because a retry is allowed against the same application.
7. **Keep the existing destination table.** `payment-destination.ts` remains the single mapping from
   normalised outcomes to confirmation, failed, pending and check-answers pages.
8. **Unknown remains `checking`.** An unreachable API, timeout or malformed success must never invite a
   second payment or show confirmation.
9. **Real environment configuration is explicit.** `DEED_POLL_API_URL`, S2S URL/name/secret,
   `WEB_PUBLIC_URL` and `PAYMENT_REDIRECT_ORIGINS` are charted and tested. A deployed pod must not fall back
   to the local mock.
10. **The mock remains for isolated development and browser tests.** It follows the API-published contract
    and is not a second implementation of Fees & Pay.
11. **Bad production payment configuration fails startup.** This intentionally supersedes the current
    recoverable fallback in `payment-origins.ts`: once the same list authorises an external redirect,
    falling back to the API origin is a permissive security decision. One validated module supplies both
    CSP and redirect validation.

## Constraints

- Strict TypeScript, ESM only, no `any`, pinned dependencies.
- Biome exclusions are load-bearing; do not widen or remove them.
- Journey answers and application id remain in the Redis session; no database or ORM.
- No PII, tokens, return URLs or payment redirect URLs in logs.
- Every applicant-facing change remains bilingual with structurally mirrored English and Welsh copy.
- Posting forms retain CSRF protection and the flow works without JavaScript.
- Validate redirect URLs before using them. The API is trusted to choose the card destination, but the web
  app must restrict it to configured HTTPS origins outside local development.

## Validation commands

Run after every task:

```bash
yarn lint
yarn build
yarn test
```

Run the targeted browser suites once the contract and deployment fixtures are wired:

```bash
TEST_URL=http://localhost:3000 yarn test:e2e
TEST_URL=http://localhost:3000 yarn test:smoke
```

Do not use `yarn dev` in the shared devcontainer; follow `CLAUDE.md` and start the pieces separately.

## Task 0: Reconcile the published contract

- [ ] Fetch the API-published OpenAPI document and compare every operation and schema with
      `libs/deed-poll-api-client/openapi.yaml`
- [ ] Record intentional changes: `/citizen` namespace, authentication, application lifecycle, status
      values, retry conflicts and error bodies
- [ ] Register `deed_poll_web` with S2S and record the accepted name for the API plan; do not leave
      registration to a later deployment task
- [x] Decide and document the payment-return binding from decision 6, including retention, cookie/session
      security, terminal cleanup and applicant recovery after expiry — **resolved 2026-09-21**, see
      decision 6 above for the choice and the evidence behind it. Implemented in
      `src/payment/payment-binding.ts`. **Recovery after expiry is deliberately nothing**: an anonymous
      applicant whose binding has expired cannot be identified, so they reach `/check-answers` with an
      empty journey. Their payment is unaffected — the API holds it, and F&P's callback resolves it — but
      this service cannot show them the outcome. That is a consequence of anonymity, and the honest
      mitigation is the confirmation email the API sends, not a longer-lived cookie
- [ ] Decide whether to generate TypeScript types or retain the existing zod-first wire schemas with a
      contract test. Keep runtime validation either way
- [ ] Remove claims in `docs/external-dependencies.md` that the API is empty or that its contract is owned
      here
- [ ] Mark completed

## Task 1: Add a reliable S2S token provider

- [x] Add the smallest supported Node dependency needed to generate the six-digit TOTP and lease a token;
      pin exact versions — `otpauth` 9.5.2, exact, one transitive dependency (`@noble/hashes`). The
      nfdiv precedent's library
- [x] Implement an async token provider under `src/api/` with validated URL, microservice name and secret
      configuration, request timeout, single-flight refresh and expiry-aware cache —
      `src/api/service-auth-token.ts`
- [x] Do not log the TOTP, secret or leased token. Log only a classified lease failure
- [x] Inject the provider into `deed-poll-api-client`; do not make the reusable client read process
      environment directly — `ApiConfig.getServiceToken`, supplied by `src/api/deed-poll-api.ts`
- [x] Add `ServiceAuthorization` to every JSON and multipart request — bare token, no `Bearer ` prefix,
      matching the `apiKey` scheme in `openapi.yaml` and every other CFT caller
- [x] Extend `ApiErrorKind` only if needed to keep authentication/configuration distinguishable from an
      unavailable application API — added `auth`, which also now classifies a 401/403 *from* the API.
      The build refused until both languages had copy for it, in `pay.ts` and `check-answers.ts`
- [x] Test startup configuration, successful leasing, concurrent calls sharing one lease, expiry refresh,
      timeout, malformed lease response and refused lease — 22 tests, over real HTTP against a lease
      server rather than a stubbed `fetch`
- [x] Test that every adapter operation sends the header and no error result includes token material —
      5 tests; all seven operations asserted, including the multipart upload
- [x] Mark completed

**Done 2026-09-21.** 1,160 unit tests pass, up from 1,133. Three things a later reader should know:

1. **Nothing yet stops a deployed pod calling a real API with no token.** The chart sets no S2S
   variables, so the provider is simply absent and the header is omitted. The startup check that would
   catch it is Task 5's, deliberately — adding it before the chart supplies the variables would refuse
   to boot in AAT.
2. **`S2S_URL` is not restricted to https**, because S2S is reached on a cluster-internal
   `service.core-compute-*.internal` address over http in every CFT environment.
3. **The secret is trimmed before use.** A vault secret arrives with a trailing newline often enough to
   matter, and the resulting wrong one-time password presents as an unregistered microservice.

## Task 2: Adopt the API-owned citizen contract

> **Started 2026-09-22, and it cannot be finished — Phase B's precondition is not met.** Measured, not
> assumed: the published api contract has **26 paths — 20 `/caseworker/**`, 5 `/judicial/**`, 1 root, and
> **zero** `/citizen/**`** (counted from `deed-poll-admin/libs/deed-poll-api-client/openapi.json`,
> regenerated 07:50 that day, which is the only published copy that exists). `deed-poll-api/docs/openapi/`
> — the artifact this plan's Phase B names — **does not exist as a directory**, and the api's `/citizen`
> package holds nothing but `package-info.java`. So four of the eight items below have nothing to point at,
> and doing them would mean inventing shapes the api has not accepted, which this plan forbids in as many
> words. **One item was genuinely outstanding and is now done** — see the note after the list.

- [ ] Update paths and wire schemas to the published `/citizen/**` operations — **blocked: there are none**
- [x] Preserve the adapter boundary: snake_case stays in wire schemas; app and journey code see camelCase —
      **verified, not changed.** `wire.ts` and `src/mock/` are still absent from the package index, and the
      one adapter remains the only thing that sees the wire shape
- [x] Map backend payment states exhaustively to the existing domain outcomes. A new state must fail the
      contract test or TypeScript build until deliberately placed — **done, and this was a real gap.**
      `paymentOutcome` mapped `created`/`pending` through a `default:` branch, so a state the backend added
      would have compiled clean and become `checking` silently. Now every member is named and the fall-through
      calls `unmappedPaymentStatus(status: never)`
- [x] Preserve 404-on-payment as `not-paid` only where the API contract still guarantees it means no attempt
      exists — **verified, not changed**, and the guarantee is recorded rather than assumed: `not-found` is the
      *only* error kind that yields `not-paid` (`payment-status.ts:53`), and every other kind resolves to
      `checking`. Re-check this the moment a citizen contract is published; it is the one mapping that depends
      on the api's 404 semantics rather than on its enum
- [x] Produce `failed`, `cancelled` or `error` only from a directly queried terminal card-payment status.
      A callback `Not paid` is unresolved and must stay `checking` — **verified, not changed.** Those three
      arise only from `result.data.status` on a `getPaymentStatus` success; nothing else in the repo can
      produce a terminal outcome, and there is no callback consumer here to confuse it with
- [ ] Map backend concurrency/already-paid responses so `startPayment` resolves status instead of rendering
      a false failure — **blocked: the response shape is the api's and is unpublished**
- [ ] Update the in-memory mock and its fixtures from the same published contract — **blocked: no contract**
- [x] Keep contract tests that mutate required fields, enum members and operation paths and prove drift is
      detected — **verified, already present.** `libs/deed-poll-api-client/src/api/contract.test.ts` asserts
      schema-set equality both ways, per-schema property and required-property equality, and enum-member
      equality against `openapi.yaml`
- [ ] Mark completed

**Partially done 2026-09-22 — four of eight items are blocked on Phase B's precondition, and the rest are
closed.** 1,227 tests pass across the workspace (546 in the root app package), one more than before.

1. **The one substantive change is the exhaustiveness guard, and it was worth doing on its own.** The old
   `default: return "checking"` was safe for the two states it was written for and **unsafe for any new
   terminal one** — a backend adding, say, `refunded` or `expired` would have held an applicant on the
   holding page until the ten-check allowance ran out, then told them nothing, rather than failing the build
   and making somebody decide. `unmappedPaymentStatus` takes `never`, so adding a member to
   `paymentStatusValueSchema` now stops `tsc`.
2. **That was verified by doing it, not by reasoning about it.** Adding `"refunded"` to the enum produced
   `error TS2345: Argument of type '"refunded"' is not assignable to parameter of type 'never'` at
   `payment-status.ts(67,36)` and `yarn build` exited 2. Reverted afterwards; the build is clean.
3. **The guard is unreachable at runtime and that is intended.** `paymentStatusValueSchema` is a `z.enum`, so
   an unknown status is rejected by the adapter as `invalid-response` and already resolves to `checking`. The
   runtime body exists for a pod older than the API it is talking to, and resolves the only safe way — never
   a terminal answer. Its test reaches it with a cast, which is the only way in.
4. **Three items were closed by verification rather than by code**, and each says what it checked so a later
   reader does not re-derive it. Two of them — the adapter boundary and the 404 semantics — are the ones most
   likely to be broken *by* Phase B, so the notes are written as things to re-check rather than as settled.
5. **Do not attempt the four blocked items as "preparation".** Phase B's own wording forbids inventing shapes
   the api has not accepted, and the temptation here is specific: web's hand-maintained `openapi.yaml`
   describes `/applications/*`, the api publishes `/caseworker/*` and `/judicial/*`, and guessing that the
   citizen namespace will mirror either is exactly the second contract this plan says not to add.

## Task 3: Harden the external redirect boundary

- [x] Validate `nextUrl` as an absolute HTTPS URL whose origin is in `PAYMENT_REDIRECT_ORIGINS`; permit the
      explicit local HTTP mock origin only outside production — `approvePaymentRedirect` in
      `src/payment/payment-origins.ts`, enforced in `startPayment` before the `303` is written
- [x] Refuse an unapproved destination as `invalid-response` and render the existing technical-failure path
      rather than redirecting — the page's existing `failed` branch already keeps the applicant on `/pay`
      with a retry, so no page change was needed
- [x] Keep the return URL free of references, amounts and statuses and sourced from `WEB_PUBLIC_URL` in
      deployed environments — **verified, not changed.** `return-url.ts` already did all three and
      `return-url.test.ts` already pinned all three
- [x] Confirm CSP `form-action`/navigation policy permits every approved lower and production GOV.UK Pay
      origin and no wildcard — **with one caveat, below.** A wildcard can no longer reach either consumer,
      and the `app.ts` wiring is now pinned
- [~] Add unit and Playwright coverage for allowed redirect, wrong scheme, lookalike hostname, path-bearing
      configured origin, malformed URL and unapproved origin — **unit coverage done for all six** (21 new
      tests, plus subdomain, non-default port, `javascript:`, relative and empty). **Playwright not done**
- [ ] Mark completed

**Partially done 2026-09-21.** 1,181 unit tests pass, up from 1,160. Three things a later reader needs:

1. **A wildcard was silently accepted, and that was the real find.** `https://*.payments.service.gov.uk`
   is a **legal CSP source expression**, and `*` is a legal hostname character, so `new URL()` parsed it
   and handed back an origin. The two consumers of the list then disagreed in the worst direction: the
   CSP would have permitted the whole subtree while the server-side check compared origins literally and
   permitted nothing — payment broken, with a log naming an origin that looks entirely correct. A
   wildcard host is now dropped at the single point both consumers read, with a message saying so at boot.
2. **"Permits every approved GOV.UK Pay origin" cannot actually be confirmed yet**, and ticking it would
   be false comfort. Nobody has told us the origins: they are item 12 of
   `docs/external-dependencies.md`, owned per environment by the Fees & Pay team, and the chart sets
   `PAYMENT_REDIRECT_ORIGINS` nowhere. What *is* confirmed is the mechanism — several origins are carried
   through, `'self'` is kept, a wildcard cannot get in, and `app.ts` demonstrably passes the list to
   helmet.
3. **Why Playwright was left.** For a *refusal* a browser proves nothing the unit tests do not: the server
   never issues the redirect, so there is no navigation to observe. The browser-only failure in this area
   is the CSP blocking an **allowed** hand-over, which the existing payment journey spec already walks.
   Driving the six refusals through a browser would need six new mock scenarios returning bad `next_url`s.
   Worth doing when the real contract lands and the mock is rebuilt from it (Task 2), not before.

## Task 4: Reconcile real payment behaviour with the pages

- [ ] Run the web flow against the API's WireMock-backed integration environment for success, pending,
      cancelled, failed, abandoned and retry outcomes
- [ ] Verify a paid application can never render `/pay` or `/payment-failed`, including Back, reload,
      bookmark and two-tab navigation
- [ ] Verify an unresolved/unknown payment can never render confirmation or offer another payment
- [ ] Verify a failed/cancelled attempt returns to the fee page and starts a new attempt against the same
      application without changing the displayed amount
- [ ] Verify the pending page's finite polling remains compatible with callbacks that may arrive up to
      30 minutes later; after automatic checks stop, the manual check remains usable
- [ ] Verify return after 24 minutes, after the full GOV.UK Pay window, after the callback window, and after
      deliberate binding expiry. None may create a second application or offer a second charge without
      first resolving the original application
- [ ] Review the current copy that says “Your application has been sent” against the backend lifecycle
      decision. Change both languages if an unpaid submission is not yet a received application
- [ ] Have an accessibility reviewer decide whether the bounded meta refresh remains acceptable; if not,
      remove automatic refresh and retain the manual status link
- [ ] Mark completed

## Task 5: Wire deployment configuration

- [x] Add the registered `deed_poll_web` S2S secret to `deed-poll-infra`/the shared Key Vault — `s2s.tf`
      copies it from the platform's `s2s-{env}` vault rather than generating it.
      [`deed-poll-infra#18`](https://github.com/hmcts/deed-poll-infra/pull/18), **open; the apply is
      outstanding and must precede the next deploy**
- [x] Map the web S2S secret into `charts/deed-poll-web/values.yaml` — `web-s2s-secret` → `S2S_SECRET`, and
      **also into the preview vault list**, which replaces rather than extends it
- [~] Set `DEED_POLL_API_URL`, S2S provider URL/name, `WEB_PUBLIC_URL` and environment-specific
      `PAYMENT_REDIRECT_ORIGINS` in AAT and preview values; add further environments only when their
      infrastructure exists — **all but `PAYMENT_REDIRECT_ORIGINS`**, which nobody has supplied. `WEB_PUBLIC_URL`
      was already set by both templates. Preview overrides the API and S2S URLs to **AAT's**, since neither has
      a preview instance
- [x] Extend `src/deployment-chart.test.ts` to pin aliases, required variables and the absence of Fees & Pay
      or GOV.UK Pay secrets — including a regex sweep of all three values files for `payment-api-key` and
      `card-payment` shaped names
- [~] Fail startup in production when the API URL is the local mock, S2S configuration is empty, the public
      URL is not HTTPS, or redirect origins are absent/invalid — **all but redirect origins**, deliberately.
      `src/deployed-configuration.ts`, 12 tests. See note 2 below
- [x] Replace `payment-origins.ts`'s fallback policy with one validated approved-origin source used by both
      Helmet CSP and `nextUrl` validation; update its rationale and tests rather than contradicting them
- [x] Update `docs/DEPLOYMENT.md`, `docs/PIPELINES.md` and `docs/external-dependencies.md`
- [ ] Mark completed

**Partially done — code 2026-09-21, closed out 2026-09-22.** 1,226 tests pass across the workspace (545 of
them in the root app package, 52 files), 12 of them new and all in `deployed-configuration.test.ts`; `yarn
lint` and `yarn build` are green. Six things a later reader needs:

1. **Two checkboxes are `[~]` for the same reason, and ticking either would be false.** `PAYMENT_REDIRECT_ORIGINS`
   cannot be set and cannot be a startup gate, because the real GOV.UK Pay origins are item 12 of
   `docs/external-dependencies.md`, owned per environment by the Fees & Pay team, and have never been supplied.
   This task is otherwise complete.
2. **That contradicts decision 11, and the contradiction is deliberate rather than an oversight.** Decision 11
   wants absent origins to fail startup. Doing so would refuse to boot the **whole service** — every
   non-payment page included — to protect a payment leg that cannot work until the API exists. So the failure
   is scoped instead: `paymentRedirectOrigins` logs at boot and returns an empty list, and
   `approvePaymentRedirect` refuses every destination. A value that *is* set and unusable **does** throw.
   **Make it a startup condition once the origins are charted** — at that point an absent value means a
   misconfigured pod rather than an unanswered external dependency, and the trade reverses. The reasoning is
   duplicated in `deployed-configuration.ts`'s docblock so it cannot be deleted by accident.
3. **The deploy's failure mode has changed, and this is the operational consequence to carry forward.** A
   missing vault secret or an unmerged S2S registration now shows up as a pod that will not boot, not as a
   service that starts and fails journeys. That is the same trade `src/security/session.ts` already makes.
   `NODE_ENV=production` in **every** deployed environment including preview — the `Dockerfile` sets it — so
   "production" means "deployed" and these checks apply to a preview pod too.
4. **Preview points at AAT, so preview writes land in AAT's data.** `values.yaml` resolves both the API and
   S2S URLs from `global.environment`, which is `preview`, and neither preview name exists: api's preview
   deploys are per-PR hosts, and S2S has no preview instance at all. Hence the override, and hence a preview
   pod using AAT's S2S secret. Acceptable while there is no data that matters; **revisit before this service
   carries any.**
5. **Three external gates now sit behind this task, none of them ours.** `deed-poll-infra#18` must apply
   before the chart's `web-s2s-secret` resolves; `service-auth-provider-app#1140` must merge before
   `deed_poll_web` is a real identity; and `azure-platform-terraform#3161` must merge before
   `deed-poll-api-{env}.service.core-compute-{env}.internal` resolves. None blocks *this* service's deploy —
   web's only readiness check is Redis, and an unreachable API is an ordinary journey state the pages render
   as copy — but all three block a working payment journey.
6. **Phase A is now complete, and that does not make the integration deployable.** Tasks 1, 3 and 5 are done
   and task 0 is part-done; tasks 2, 4 and 6 are Phase B and C. Both phases are gated on
   `deed-poll-api`'s [`fees-and-pay-1-ways-to-pay-card.md`](../../../deed-poll-api/docs/plans/fees-and-pay-1-ways-to-pay-card.md),
   which as at 2026-09-22 has **not been started** — 0 of 72 checkboxes, and its `/citizen/**` package holds
   nothing but `package-info.java`. Do not open Phase B expecting a contract to pin.

## Task 6: End-to-end and deployed proof

- [ ] Keep isolated E2E tests against the local mock for deterministic page behaviour
- [ ] Add a contract/integration suite against the real API with Fees & Pay WireMock: submit → fee → card
      redirect → return → pending → callback/poll success → confirmation
- [ ] Cover declined/cancelled retry, browser abandonment, API outage, token-lease outage, malformed API
      success, unapproved redirect, already-paid double-click, return after the 24-minute old timeout and
      deliberate payment-binding expiry
- [ ] Add the smallest deployed smoke journey possible without charging a real card; agree sandbox test data
      and cleanup with Fees & Pay
- [ ] Record AAT evidence that the browser reaches the GOV.UK Pay sandbox, returns to the configured public
      URL and reaches confirmation only after backend success
- [ ] Record final unit, E2E, smoke and accessibility totals and mark completed

## Success criteria

- The deployed browser journey uses the real API and never calls Fees & Pay directly.
- Every API request carries a freshly leased or valid cached `deed_poll_web` S2S token.
- The fee displayed is the amount the backend charges.
- Only an API-confirmed success reaches confirmation.
- Unknown and delayed outcomes cannot produce a second charge.
- Redirects are restricted to configured GOV.UK Pay origins.
- Local development and deterministic E2E tests continue to work through a contract-faithful mock.
- No Fees & Pay credential, fee code, amount, callback consumer or Service Bus configuration exists in this
  repo.

## Out of scope

- Fee Register lookup and fee policy.
- Service Request creation, GOV.UK Pay credentials, payment callback processing and reconciliation.
- PBA, telephony, cash/cheque and refunds.
- Save and return or citizen IDAM login.
- Reworking the rest of the applicant journey.
