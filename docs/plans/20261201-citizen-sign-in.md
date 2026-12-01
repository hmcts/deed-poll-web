# Plan: citizens sign in to deed-poll-web with IDAM (phase 1 of 4)

## Overview

deed-poll-web is anonymous today (plan 01 decision 3, which kept "the session/state boundary clean enough that IDAM
citizen login can be added later"). Citizens are to be able to save an application and come back to it, see a
dashboard of their applications, and see how long the next step usually takes. All of that needs an account, so this
first phase adds **IDAM citizen sign-in** and nothing else: no saving, no dashboard and no api change.

The four phases (Steve, 2026-12-01), each its own plan:

1. **Sign-in (this plan).** An IDAM client for deed-poll-web, sign-in before an application is started, sign-out.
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
- **Sign-in is a server-side authorization-code flow**: `openid-client` 6 with discovery, PKCE and refresh in
  pcs-frontend (`src/main/modules/oidc/oidc.ts`) and finrem-citizen-ui, which is the same library and approach as
  deed-poll-admin's `src/auth/idam.ts`.
- **Backends own their citizen data by IDAM user id**, where they are Postgres-first: pcs-api's
  `GET /cases/citizen-claims` and pt-api's `GET /applications` resolve the bearer through IDAM and filter their own rows
  by the user id. That is phase 2's model, and it writes no AM role assignment, unlike CCD case roles.

## Decisions (implement these, do not revisit)

1. **The IDAM client is `deed-poll-web`**, shaped like `finrem-citizen-ui`: `idam_frontend: HMCTS_ACCESS`,
   `required_issuer: IDAM`, `self_registration_allowed: true`, `mfa_required: false`, grant types
   `authorization_code` and `refresh_token`, scopes `openid profile roles`, redirect
   `https://deed-poll-web.<<ENV>>.platform.hmcts.net/oauth2/callback` and post-logout
   `https://deed-poll-web.<<ENV>>.platform.hmcts.net/signed-out`. AAT adds the staging host
   (`deed-poll-web-staging.aat.platform.hmcts.net`) and `http://localhost:3000`. AAT, demo and ITHC add the
   `password` and `client_credentials` grants for the test-user tooling, as admin's do. **Prod and perftest are
   excluded** until web is deployed there. The secret is `web-idam-client-secret` in `deed-poll-<<ENV>>`, prefixed by
   component as `admin-idam-client-secret` is (`IDAM-REPLY.local.md`).
2. **Citizens hold the shared `citizen` role, and nothing else is asked of IDAM or AM.** A signed-in user without
   `citizen` (a caseworker, say) is refused with a page that says this service is for applicants, signs them out
   locally, and links to IDAM's sign-out. Nothing from AM.
3. **Sign in before starting an application.** The start page, the footer pages, cookies, errors, health, assets and
   the signed-out page stay public. Every journey page needs a signed-in citizen. A request for one without a session
   is sent to sign in and brought back (`returnTo`, a same-site path only, checked again at the callback).
4. **Port deed-poll-admin's sign-in, do not invent one.** Take, adapted and with their tests: discovery with its
   failure cooldown (`src/auth/idam.ts`), the login and callback with PKCE, state and nonce, `returnTo`
   (`src/auth/return-to.ts`), session regeneration at sign-in (web already has `src/security/regenerate-session.ts`),
   the refresh middleware, end-session-first sign-out to a public `/signed-out` (`src/auth/end-session.ts`,
   `src/pages/signed-out/`), and the global allowlist gate (`src/auth/require-auth.ts`). **Do not** take the persona
   switcher, `GET /me` capabilities or role gates: they are staff concepts. `openid-client` is pinned to admin's
   version (`6.8.9`).
5. **The session keeps its 24-minute idle limit** (`src/security/session.ts`), with tokens held server-side in it.
   Sign-in regenerates the session, so nothing from before sign-in is carried across. Because sign-in comes before the
   first question, there are no answers to lose.
6. **Nothing is sent to deed-poll-api yet.** Phase 2 adds the citizen's bearer to api calls and the api's check of it.
   This plan stores the IDAM user id (`sub`/`uid`) and the access token for phase 2 to use.
7. **A deployed pod refuses to start without its IDAM settings**, as it does today without S2S
   (`src/deployed-configuration.ts`): issuer, client id, client secret and redirect URI, the redirect on `https`.
8. **This replaces `CLAUDE.md`'s architecture decision 3** ("The citizen is anonymous. No login."), by Steve's
   decision of 2026-12-01. Decision 2 there ("`deed-poll-api` does not exist yet") is also out of date: the api is
   deployed, it just has no citizen operations. Both are rewritten in Task 8, so the next reader is not told to keep
   the service anonymous.
9. **Order across repos:** the vault secret (deed-poll-infra) must exist in an environment before a chart that mounts
   it deploys there, or the pod's Key Vault mount fails. So: deed-poll-infra, then idam-access-config, then this
   repo's chart.

## Repos and changes

| Repo | Change |
|---|---|
| `hmcts/deed-poll-infra` | `random_password.web_idam_client_secret` and `azurerm_key_vault_secret` `web-idam-client-secret`, as `admin_idam_client_secret` (`key-vault.tf`). Applies to AAT and prod from master, demo by the master sync, ITHC from the `ithc` branch. |
| `hmcts/idam-access-config` | `apps/deed-poll/base/services.yaml`: the `deed-poll-web` client (decision 1). `aat/`, `demo/`, `ithc/` `services.yaml`: the non-prod grants and AAT's extra redirects. |
| `hmcts/deed-poll-web` | Sign-in itself (tasks 3–8). |
| `hmcts/cnp-flux-config` | Nothing: the chart derives the IDAM settings from `global.environment`. |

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
- Never log a token, an id token, a code, a `state`, an email address or a name.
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
- [ ] PR ([deed-poll-infra#52](https://github.com/hmcts/deed-poll-infra/pull/52)), then confirm the secret in `deed-poll-aat`, `deed-poll-demo` and, after the `ithc` branch update,
  `deed-poll-ithc`.

### Task 2: The IDAM client (idam-access-config)

- [x] Add `deed-poll-web` per decision 1, with the overlays ([idam-access-config#1095](https://github.com/hmcts/idam-access-config/pull/1095), draft until #52 applies). The non-prod grants are in base, safe while prod is excluded, so as not to collide with #1093's new `demo/services.yaml`. Note the `required_issuer`/`idam_frontend` choice and the
  shared `citizen` role in the PR, and that no AM change is needed.
- [ ] After it applies, create a citizen test user in AAT (`scripts/idam-test-user user -p deed-poll --client-id
  deed-poll-web -r citizen`) and prove a password-grant login.

### Task 3: Configuration, chart and the deployed guard

- [ ] Add `openid-client` `6.8.9`. Config: `idam.issuerUrl`, `idam.clientId` (`deed-poll-web`), `idam.clientSecret`,
  `idam.redirectUri`, with `custom-environment-variables.json` mappings.
- [ ] Chart: `IDAM_ISSUER_URL` `https://hmcts-access.{{ .Values.global.environment }}.platform.hmcts.net/o`,
  `IDAM_CLIENT_ID`, `IDAM_REDIRECT_URI` from the ingress host, and `web-idam-client-secret` as `IDAM_CLIENT_SECRET`
  in `keyVaults`. Preview: the AAT issuer, and its own `${SERVICE_FQDN}` redirect (AAT's `allow-pr-redirects`).
- [ ] Extend `assertDeployedConfiguration` (decision 7), with tests. Update `src/deployment-chart.test.ts`.

### Task 4: Sign-in, callback and the gate

- [ ] Port `idam.ts` (discovery, cooldown), `/login`, `/oauth2/callback` and `return-to.ts` (decision 4), with tests.
  The callback regenerates the session and stores `{ accessToken, refreshToken, idToken, subject, roles }`.
- [ ] The `citizen` role check and its refusal page (decision 2).
- [ ] The allowlist gate (decision 3): public paths listed once, everything else needs a signed-in citizen.
  `app.test.ts` proves every journey page is covered.

### Task 5: Refresh

- [ ] Port the refresh middleware: refresh before the access token expires, and end the session if IDAM refuses.
  Make sure the idle limit still applies (a refresh must not extend a session past 24 minutes idle).

### Task 6: Sign-out

- [ ] `POST /logout` (a GET renders a page whose one button posts, as admin's does): end the session here first, then
  IDAM's end-session URL with `id_token_hint` and the post-logout URI, falling back to the public `/signed-out` page if
  IDAM cannot be discovered. Add IDAM's issuer origin to the CSP's `form-action`.

### Task 7: Pages and copy

- [ ] Header: "Sign out" when signed in. Start page: "Start now" goes to sign-in. The signed-out and refusal pages.
  All copy in `en` and `cy` (`cy` mirroring `en` pending translation, as elsewhere).

### Task 8: End to end, docs and measurements

- [ ] Local IDAM: reuse the IDAM simulator deed-poll-admin's `docker-compose.yml` runs (`rse-idam-simulator:local`,
  port 5556), rather than a second one, which would collide with it in the shared devcontainer as web's Redis already
  does (`CLAUDE.md`, "Core Development Commands"). Seed a citizen user for web's client. Document both in README.
- [ ] Every existing e2e journey now has to sign in first: give them one shared signed-in storage state (as
  deed-poll-admin's `e2e-tests/tests/auth.setup.ts` does). Add a journey: the start page, sign in, a journey page,
  sign out, the signed-out page, and a journey page refused without a session.
- [ ] Conformance: the captured MoJ service is anonymous, so the start page's "Start now" going to IDAM, and the new
  header link, are expected differences. Record them in `docs/conformance.md` rather than chase the parity score.
- [ ] Update `CLAUDE.md` (decisions 2 and 3, decision 8 above), `docs/ARCHITECTURE.md` ("the citizen is anonymous") and
  `docs/DEPLOYMENT.md` (the secret, the variables, the order).
- [ ] Record final `yarn lint`, `yarn test`, `yarn build` and `yarn test:e2e` against Task 0.

## Not in this plan

- Anything in deed-poll-api (phase 2), saving answers (phase 2), the dashboard (phase 3) and timings (phase 4).
- Prod: web isn't deployed there yet. The prod IDAM client and its `www` host come with web's prod deployment.
