# Plan: citizens sign in to deed-poll-web with IDAM (phase 1 of 4)

## Overview

deed-poll-web is anonymous today (plan 01 decision 3, which kept "the session/state boundary clean enough that IDAM
citizen login can be added later"). Citizens are to be able to save an application and come back to it, see a
dashboard of their applications, and see how long the next step usually takes. All of that needs an account, so this
first phase adds **IDAM citizen sign-in** and nothing else: no saving, no dashboard and no api change.

The decision is recorded in deed-poll-documentation as **ADR-0011** ("Citizens sign in to deed-poll-web with IDAM",
superseding ADR-0001) and **ADR-0012** ("Ending a deed-poll-web session ends the citizen's IDAM session"),
[deed-poll-documentation#15](https://github.com/hmcts/deed-poll-documentation/pull/15).

The four phases (Steve, 2026-12-01), each its own plan:

1. **Sign-in (this plan).** An IDAM client for deed-poll-web, a public eligibility check, sign-in before the
   application starts, sign-out.
2. **Save and return.** deed-poll-api's first `/citizen/**` operations: the application is created as a draft when the
   citizen starts and saved page by page, owned by the citizen's IDAM user id. A draft is kept for a **Delivery
   Manager setting, 30 days to start**. These are also the citizen endpoints submission has been waiting for.
3. **Dashboard.** The signed-in citizen's applications and the status of each, as a view model the api computes.
4. **How long the next step usually takes.** From the **median the management information dashboard already
   computes** for each stage (deed-poll-api `domain/mi`, `StageInterval` and `DurationFigures.medianDays`).

## How other CFT services do it (researched 2026-12-01)

Every CFT citizen service signs people in the same way, and none needs anything from Access Management:

- **One IDAM client per citizen frontend** in `hmcts/idam-access-config`, with `self_registration_allowed: true` and
  `mfa_required: false`. The newest (financial remedy's `finrem-citizen-ui`, `apps/financial-remedy/base/services.yaml`)
  also set `idam_frontend: HMCTS_ACCESS` and `required_issuer: IDAM`, which the repo's README says new services should
  prefer, and which deed-poll-admin's client already uses.
- **The `citizen` role is shared**, defined once in `apps/common/base/roles.yaml`. Services do not define their own.
- **"Create an account" is IDAM's own page** ("Sign in or create an account"). No frontend builds its own.
- **Sign-in is a server-side authorization-code flow**: `openid-client` 6 with discovery and PKCE in pcs-frontend
  (`src/main/modules/oidc/oidc.ts`) and finrem-citizen-ui, which is the same library and approach as
  deed-poll-admin's `src/auth/idam.ts`.
- **Backends own their citizen data by IDAM user id**, where they are Postgres-first: pcs-api's
  `GET /cases/citizen-claims` and pt-api's `GET /applications` resolve the bearer through IDAM and filter their own rows
  by the user id. That is phase 2's model, and it writes no AM role assignment, unlike CCD case roles.

## Decisions (implement these, do not revisit)

Decisions 2, 3, 5, 6 and 10 were changed or added after Birch's review (2026-12-02); Steve's choices are marked.

1. **The IDAM client is `deed-poll-web`**, shaped like `finrem-citizen-ui`: `idam_frontend: HMCTS_ACCESS`,
   `required_issuer: IDAM`, `self_registration_allowed: true`, `mfa_required: false`, scopes `openid profile roles`,
   redirect `https://deed-poll-web.<<ENV>>.platform.hmcts.net/oauth2/callback` and post-logout
   `https://deed-poll-web.<<ENV>>.platform.hmcts.net/signed-out`. AAT adds the staging host
   (`deed-poll-web-staging.aat.platform.hmcts.net`) and `http://localhost:3000`. AAT, demo and ITHC have the
   `password` and `client_credentials` grants for the test-user tooling, as admin's do. **Prod and perftest are
   excluded** until web is deployed there. The secret is `web-idam-client-secret` in `deed-poll-<<ENV>>`, prefixed by
   component as `admin-idam-client-secret` is (`IDAM-REPLY.local.md`). The client also has the `refresh_token`
   grant (idam-access-config#1095); web does not use it (decision 5), and it can be dropped with the prod change.
2. **No role check on the citizen** (Steve, 2026-12-02). A signed-in user without the shared `citizen` role is
   logged (a fixed message, no identifier) and carries on. There is no refusal page. Phase 2's ownership check in
   the api is what protects an application. Nothing from AM.
3. **A public eligibility check, then sign-in when the application starts** (Steve, 2026-12-02). The questions that
   can rule someone out sit after the names and address in the journey, so they cannot simply be left public. Instead:
   - **There is no start page in this service**: GOV.UK's guidance page is the start, and its "Start now" enters at
     `/`. `/` sends a visitor who is not signed in to **`/eligibility`**, and a signed-in one on to `/journeytype`
     (phase 3: their dashboard). `/eligibility` says plainly who can and cannot use the service, then asks
     `/ajnationality`'s question with its four options. It holds no name, date or address (Birch's second review,
     P1-3).
   - **"None of these"** goes to a public page that says the applicant may not be able to use the service, and lets
     them carry on, as `/cannot-use-this-service` does today (the rebuild warns rather than stops, so that a
     caseworker decides). The other three options go straight to sign-in.
   - **That one answer, and nothing else, crosses sign-in** (decision 5) and prefills `/ajnationality`, so nobody is
     asked twice. The pre-sign-in session may have been planted, so it is copied only if it is exactly one of the
     four option values, checked again at prefill, and only ever prefills: `/ajnationality` still has to be posted,
     and its own validation still applies (P1-5). In phase 2 it goes into the draft when the draft is created, and a
     returning citizen's existing draft wins over it.
   - The place-of-birth exit (`dateofbirth.ts`) depends on later answers and stays in the journey.
   - `/`, `/eligibility` and its warning page, the footer pages, `/cookies` and `/cookies/save-preferences` (the
     banner's form, P1-2), `/health` and `/health/…`, `/favicon.ico`, `/assets/…`, `/logout`, `/session-timed-out`
     and `/signed-out` are public, each by exact path or a `/`-terminated prefix, and Vite's paths only in
     development (P1-6). **Every journey page from `/journeytype` on needs a signed-in
     citizen.** A request for one without a session is sent to sign in and brought back (`returnTo`, a same-site path
     only, checked again at the callback). `/payment-return` stays gated.
4. **Port deed-poll-admin's sign-in, do not invent one.** Take, adapted and with their tests: discovery with its
   failure cooldown (`src/auth/idam.ts`), the login and callback with PKCE, state and nonce, `returnTo`
   (`src/auth/return-to.ts`), end-session-first sign-out to a public `/signed-out` (`src/auth/end-session.ts`,
   `src/pages/signed-out/`), the global allowlist gate (`src/auth/require-auth.ts`), and the guarded session store
   (decision 5). **Do not** take the refresh middleware, the persona switcher, `GET /me` capabilities or role gates.
   `openid-client` is pinned to admin's version (`6.8.9`).
   - **The callback restarts sign-in** (a fresh `/login` with the same `returnTo`) when its `state` is missing or does
     not match, for example after a back button or a second tab, rather than showing an error.
   - **The applicant's language goes to IDAM** (`ui_locales`), so a Welsh session gets IDAM's Welsh pages.
5. **The session** (Steve, 2026-12-02; ADR-0011 and ADR-0012):
   - **Sign-in starts an empty session.** It is a new, sign-in-specific regenerate, not web's existing
     `regenerateSession`, which carries everything across. Only the eligibility answer (decision 3) is copied, named
     in one allowlist, with a test that nothing else crosses.
   - **Idle 24 minutes, as now, plus an absolute limit.** The absolute limit is measured from sign-in and is never
     longer than the access token's lifetime; read the lifetime from the token's `exp` rather than assuming it.
   - **No refresh.** When the access token expires, the session ends.
   - **Ending a session ends the IDAM session too**, on sign-out and on a timeout, as admin does (ADR-0012). For
     that, the session record is kept a while past the idle limit (the store's TTL is longer than the cookie's), and
     the idle and absolute limits are decided from timestamps held in the session, not from the record vanishing. A
     timed-out request ends the session here, then goes to IDAM's end-session, then to `/session-timed-out`. If IDAM
     discovery is failing, only the local end happens and the local page is shown.
   - **The guarded session store** (admin's E01 fix): a request still in flight after sign-out or a timeout must not
     recreate the record. Take that store alone, not the rest of admin's `session.ts`.
   - Tokens are held server-side in the session, never in a cookie.
   - **The session cookie is `__Host-connect.sid` when deployed** (P1-8), `connect.sid` over local http. Both are in
     the cookie manifest. Front Door's WAF cookie exclusion (azure-platform-terraform#3323) must name the new one.
6. **Nothing is sent to deed-poll-api yet.** Phase 2 adds the citizen's bearer to api calls and the api's check of it.
   This plan stores the IDAM user id and the access token for phase 2. **The user id is `uid` from `/o/userinfo`**,
   as pcs-api and pt-api use, not the id token's `sub` (in IDAM that can be the email address). Confirm both claim
   names against AAT in Task 2 before relying on them.
7. **A deployed pod refuses to start without its IDAM settings**, as it does today without S2S
   (`src/deployed-configuration.ts`): issuer, client id, client secret and redirect URI, the redirect on `https`.
8. **This replaces `CLAUDE.md`'s architecture decision 3** ("The citizen is anonymous. No login."), by Steve's
   decision of 2026-12-01 (ADR-0011). Decision 2 there ("`deed-poll-api` does not exist yet") is also out of date: the
   api is deployed, it just has no citizen operations. Both are rewritten in Task 8, so the next reader is not told to
   keep the service anonymous.
9. **Order across repos:** the vault secret (deed-poll-infra) must exist in an environment before a chart that mounts
   it deploys there, or the pod's Key Vault mount fails. So: deed-poll-infra, then idam-access-config, then this
   repo's chart.
10. **The payment binding follows the citizen.** `src/payment/payment-binding.ts`'s cookie restores a payment return
    to the session that started it. Once there is an account, bind it to a keyed hash of the `uid` as well, so a
    return is restored only for the citizen who started the payment. The cookie still carries no answers.
11. **Before prod** (not in this plan, recorded so it is not lost): remove the `password` and `client_credentials`
    grants from the client, add the prod redirect URIs, and set prod's issuer
    (`https://hmcts-access.service.gov.uk/o`) by a flux override, since the chart derives it from
    `global.environment`. If IDAM asks about `issuer_override`, finrem-citizen-ui is the precedent.

## Repos and changes

| Repo | Change |
|---|---|
| `hmcts/deed-poll-infra` | `random_password.web_idam_client_secret` and `azurerm_key_vault_secret` `web-idam-client-secret`, as `admin_idam_client_secret` (`key-vault.tf`). Applies to AAT and prod from master, demo by the master sync, ITHC from the `ithc` branch. |
| `hmcts/idam-access-config` | `apps/deed-poll/base/services.yaml`: the `deed-poll-web` client (decision 1). `aat/services.yaml`: AAT's extra redirects. |
| `hmcts/deed-poll-documentation` | ADR-0011 and ADR-0012 (#15). |
| `hmcts/deed-poll-web` | Sign-in itself (tasks 3–8). |
| `hmcts/cnp-flux-config` | Nothing in non-prod: the chart derives the IDAM settings from `global.environment`. |

## Validation commands

```bash
yarn lint
yarn test
yarn build
```

Record the baselines in Task 0 before changing anything, and measure against them. `yarn test:e2e` runs by hand
(Task 8) with Redis and the IDAM simulator up.

## Constraints

- Run every build and test in the foreground. Check `pgrep -f 'turbo|vitest|playwright'` first and wait if one is
  running.
- No new dependency beyond `openid-client` (pinned).
- Never log a token, an id token, a code, a `state`, a `uid`, an email address or a name.
- Commit after each task.

## Tasks

### Task 0: Baselines

- [x] Record `yarn lint`, `yarn test` and `yarn build` results on this branch's base in this section.

**Baselines, 2026-12-01, on `origin/master` `ff6ccdf`:** `yarn lint` exit 0; `yarn build` exit 0; `yarn test`
`14 successful, 14 total`. Web: 53 files, 563 tests. Libraries: `@hmcts/deed-poll-journey` 297 (29 files);
`@hmcts/deed-poll-api-client` 91 (3); `cloud-native-platform` 128 (9); `express-govuk-starter` 134 (12);
`express-session-postgres` 40 (2); `simple-router` 43 (4); `express-session-redis` 7 (1).

### Task 1: The vault secret (deed-poll-infra)

- [x] Add `random_password.web_idam_client_secret` (64, no specials) and the `web-idam-client-secret` vault secret,
  commented as admin's is (a rotation invalidates every code exchange until IDAM's pipeline runs again).
- [ ] PR ([deed-poll-infra#52](https://github.com/hmcts/deed-poll-infra/pull/52)), then confirm the secret in
  `deed-poll-aat`, `deed-poll-demo` and, after the `ithc` branch update, `deed-poll-ithc`.

### Task 2: The IDAM client (idam-access-config)

- [x] Add `deed-poll-web` per decision 1, with the overlays
  ([idam-access-config#1095](https://github.com/hmcts/idam-access-config/pull/1095), draft until #52 applies). The
  non-prod grants are in base, safe while prod is excluded, so as not to collide with #1093's new
  `demo/services.yaml`. The PR notes the `required_issuer`/`idam_frontend` choice, the shared `citizen` role, and
  that no AM change is needed.
- [ ] After it applies, create a citizen test user in AAT (`scripts/idam-test-user user -p deed-poll --client-id
  deed-poll-web -r citizen`) and prove a password-grant login. Record which userinfo claims carry `uid`, the email
  and the roles, and the access token's lifetime (decisions 5 and 6).

### Task 3: Configuration, chart and the deployed guard

- [x] Settings: `src/auth/idam-settings.ts` reads `IDAM_ISSUER_URL`, `IDAM_CLIENT_ID`, `IDAM_CLIENT_SECRET` and
  `IDAM_REDIRECT_URI` from `process.env`, with local defaults for the simulator. **Not through `config`**, as this
  task first said: `config` resolves before the vault is mounted, which is why `service-auth-token.ts` reads
  `process.env` too. `openid-client` is added in Task 4, where it is first used.
- [x] Chart: `IDAM_ISSUER_URL` `https://hmcts-access.{{ .Values.global.environment }}.platform.hmcts.net/o`,
  `IDAM_CLIENT_ID`, `IDAM_REDIRECT_URI` from the ingress host, and `web-idam-client-secret` as `IDAM_CLIENT_SECRET`
  in `keyVaults`. Preview: the AAT issuer, and its own `${SERVICE_FQDN}` redirect (AAT's `allow-pr-redirects`).
- [x] Extend `assertDeployedConfiguration` (decision 7), with tests. Update `src/deployment-chart.test.ts`.

**After Task 3, 2026-12-02:** `yarn lint` exit 0; `yarn build` exit 0; `yarn test` `14 successful, 14 total`. Web:
54 files, 581 tests (+18). Libraries unchanged. A chart with the new secret cannot deploy anywhere until
deed-poll-infra#52 has applied there (decision 9); preview mounts AAT's.

### Task 4: Sign-in, callback and the gate

- [x] Port `idam.ts` (discovery, cooldown), `/login`, `/oauth2/callback` and `return-to.ts` (decision 4), with tests:
  the restart on a missing or mismatched `state`, and `ui_locales`. PKCE and `state`, as admin; no nonce, which
  admin does not send either.
- [x] The callback fetches `/o/userinfo`, starts an empty session (decision 5, `src/auth/citizen-session.ts`) and
  stores `{ uid, accessToken, idToken, expiresAt, authenticatedAt, lastSeenAt }`. Roles are read only to log a
  missing `citizen` role (decision 2), and not kept.
- [x] The allowlist gate (decision 3, `src/auth/require-citizen.ts`), mounted after the rate limiters and before the
  multipart parser. A GET without a session goes to `/login` with its `returnTo`; anything else gets a 303 to
  `/login`. `require-citizen.test.ts` reads `src/pages` off the filesystem and the journey's page registry, and
  proves only the pages decision 3 names are public. (Task 7 adds `/eligibility`, `/signed-out` and the rest.)

**After Task 4, 2026-12-02:** `yarn lint` exit 0; `yarn build` exit 0; `yarn test` `14 successful, 14 total`. Web:
638 tests (+57). The e2e journeys, the conformance harness and the deployed smoke now meet the gate; Task 8 fixes
them.

### Task 5: Session lifetime and the guarded store

- [x] Idle (24 minutes) and absolute (8 hours, `ABSOLUTE_TIMEOUT_HOURS`) limits decided from the session's
  timestamps in `src/auth/session-lifetime.ts`, the absolute end never later than the token's `exp`. The store keeps a
  signed-in record until just after that end (`sessionStoreTtl`), an anonymous one for 24 minutes as before, and
  the cookie lasts the absolute limit, so a timed-out browser still sends it.
- [x] A timeout ends the session here, then at IDAM, then shows `/session-timed-out`; with discovery failing, the
  local end only (ADR-0012). `/session-timed-out` is added to #1095's post-logout addresses.
- [x] The guarded session store (`src/auth/guarded-session-store.ts`), admin's without the refresh lease, under its
  own key prefix `web-sess:`; its tests run against a real Redis and skip without one, as admin's do.

### Task 6: Sign-out

- [x] `GET /logout` shows a button that posts; `POST /logout` ends the session here, then sends the browser to
  IDAM's end-session with `id_token_hint` and `/signed-out`, or straight to `/signed-out` if IDAM cannot be
  discovered. IDAM's issuer origin is added to the CSP's `form-action`. `/logout`, `/signed-out` and
  `/session-timed-out` are public.

**Birch's second review, 2026-12-02**, of Task 4's commit: P1-1 (the cookie outliving the idle limit) and the order of
the lifetime check before the gate were already met by Task 5. P1-2, P1-4 (the callback checks `state` before
consuming the flow, error responses included), P1-6 and P1-8 are fixed after Task 6; P1-3 and P1-5 are Task 7.

**After Tasks 5 and 6, 2026-12-02:** `yarn lint` exit 0; `yarn build` exit 0; `yarn test` `14 successful, 14 total`.
Web: 664 tests (+26), the guarded store's five against a local Redis.

### Task 7: Pages, copy and the payment binding

- [x] `/` sends a visitor to `/eligibility`, or a signed-in citizen on to `/journeytype` (decision 3).
- [x] `/eligibility` (`src/pages/eligibility/`) with `/ajnationality`'s four options read from its definition, and
  `/eligibility/may-not-be-eligible`. The answer crosses sign-in only if it is one of the options
  (`src/eligibility/eligibility.ts`) and prefills `/ajnationality` through a GET-only `prefill` option on
  `createJourneyPage`, which never stores it. **The "who can use this service" copy is a draft for Steve.**
- [x] "Sign out" under the header when signed in: the starter's `site-header.njk` renders an optional
  `serviceNavigation` (GOV.UK Frontend 6's header has no navigation), set by `src/auth/service-navigation.ts`. The
  signed-out and timed-out pages came with Tasks 5 and 6. `cy` mirrors `en` pending translation, except the header
  link.
- [ ] The payment binding keyed to the `uid` (decision 10), with tests that a return for another citizen is not
  restored. **Deferred to the submission plan**: nothing reaches payment until submission exists, and the binding's
  shape will change with it.

**After Task 7, 2026-12-02:** `yarn lint` exit 0; `yarn build` exit 0; `yarn test` `14 successful, 14 total`. Web:
686 tests, 5 of them the guarded store's, skipped without Redis.

### Task 8: End to end, docs and measurements

- [x] Local IDAM: deed-poll-admin's simulator (`deed-poll-idam`, `rse-idam-simulator:local`, 5556), which accepts
  web's client and redirect and returns `uid` from userinfo. It advertises `endSession` but answers 404, as admin's
  `sign-out.spec.ts` records, so the e2e checks the redirect to it. README documents both.
- [x] e2e: `e2e-tests/tests/deed-poll/sign-in.ts` signs in per test through `/eligibility` and the simulator's form;
  `e2e-tests/global-setup.ts` seeds the citizen. `walkToCheckAnswers`, the journey spec, the Welsh spec and the
  homepage spec sign in or expect `/eligibility`. New `sign-in.spec.ts`: the eligibility check with its error and
  warning, sign-in, the prefill, sign-out and the refusal afterwards. `/start-again` now keeps a signed-in
  citizen signed in and clears only the journey, since "Sign out" is how a shared machine is left. **Not done:**
  web's mock and admin's both default to port 3200; the e2e reuses whatever is listening there.
- [x] Smoke: `/` answers 302 to `/eligibility`, and `/journeytype` without a session goes to `/login` and then IDAM's
  `/o/authorize` with `client_id=deed-poll-web`. `docs/PIPELINES.md` updated.
- [x] Conformance: the harness client signs in through the simulator when the gate sends it to `/login`, and the a11y
  suite signs in before each page when pointed at the app; fixture mode is untouched. Results against
  `origin/master` `ff6ccdf` in `docs/conformance.md`.
- [x] `CLAUDE.md` decisions 2 and 3, `docs/ARCHITECTURE.md` and `docs/DEPLOYMENT.md` updated, linking ADR-0011 and
  ADR-0012.
- [x] Final results, below.

**Final, 2026-12-02, against Task 0:** `yarn lint` exit 0 (was 0); `yarn build` exit 0 (was 0); `yarn test`
`14 successful, 14 total` (was 14). Web 687 tests (was 563), the guarded store's five against a local Redis;
libraries unchanged. `yarn test:e2e --workers=1`: 23 passed. Conformance against `origin/master` `ff6ccdf`:
integrity 29/29 both; parity 64/136 both, the same failures; improvements 19/29 both, the same failures; a11y 14
passed, 11 failed, 1 skipped both, the same failures (`docs/conformance.md`).

**Birch's review of the code, 2026-12-02** (`ff6ccdf..cb58429`), fixed after Task 8:

1. The guarded store compares only the incarnation on an update, not `rev`: web has no `saveReconciled`, so two
   overlapping requests would have lost a write behind an ordinary page. A refused save after the response is
   dropped with a fixed line (`src/auth/session-write-refusals.ts`).
2. Only a navigation or a non-GET ends a timed-out session: a subresource, fetch, prefetch or prerender
   (`Sec-Fetch-Mode` other than `navigate`, or `Sec-Purpose`) is left for the next navigation, and assets, probes
   and the icon never end one or count as activity.
4. `Cache-Control: no-store` on every page (`src/security/no-store.ts`), and `Clear-Site-Data: "cache"` on sign-out.
5. A callback with no flow restarts sign-in once, marking the new `state`; a second is the sign-in-failed page with
   a line about cookies, not a redirect loop.
6. The eligibility answer is cleared on start again and once `/ajnationality` has been posted.
- A session part-way through signing in is kept two hours, for an activation email. A conformance integrity check
  (`S-1`, `S-2`) proves a request without a session is refused, since the harness otherwise signs in by itself.

3. **A slow payer** (Steve, 2026-12-02). GOV.UK Pay allows 90 minutes against our 24. A citizen back at
   `/payment-return` after the idle limit, **in a browser holding the payment binding cookie**, has the session ended
   here but not at IDAM, and goes straight to `/login?returnTo=/payment-return`. IDAM signs them back in (or asks
   for their password if its session has lapsed), and the binding cookie restores the application and reference.
   Nothing is lost: by payment the answers are already submitted. Without the cookie, `/payment-return` times out like
   any page. Unit-tested in `session-lifetime.test.ts`; no e2e, which would mean waiting out the idle limit.

**After the fixes:** `yarn lint` exit 0; `yarn build` exit 0; `yarn test` `14 successful, 14 total`, web 711 tests;
`yarn test:e2e --workers=1` 23 passed; conformance integrity 31/31.

## Not in this plan

- Anything in deed-poll-api (phase 2), saving answers (phase 2), the dashboard (phase 3) and timings (phase 4).
- Prod: web isn't deployed there yet. The prod IDAM client changes (decision 11) and its `www` host come with web's
  prod deployment.
