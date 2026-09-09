# External dependencies

Things `deed-poll-web` needs that are **not code in this repo** and cannot be unblocked by writing
any. Each has an owner outside the team or a lead time measured in days. Start them in parallel with
the build; none of them blocks plan 01, which runs entirely against a mock.

The sister repo's experience is the reason this file exists: on `deed-poll-admin` the code reached
completion and then waited on IDAM registration and four Azure secrets that nobody had asked for
early enough.

**Two items are the ones most likely to be lost, so they are named up front.** Neither was changed by the
Jenkins cutover, and both are still owed:

- **Authenticating this app to `deed-poll-api`** — `openapi.yaml` requires a `ServiceAuthorization` header
  on every operation and the adapter does not yet send one. This needs an S2S microservice name for
  `deed-poll-web` itself, which is a **different** credential from the one `deed-poll-api` needs for Fees
  & Pay. See the `deed-poll-api` table below; it is not optional, and it cannot be closed with a static
  token in an environment variable.
- **A `cnp-jenkins-config` entry for `hmcts/deed-poll-web`** — see Platform and deployment below. It could
  not be raised before `Jenkinsfile_CNP` existed; that file now exists, so it is the next external step.

## Fees & Pay (Ways2Pay card payments)

`deed-poll-api` is the integrating service, not this app, so most of these are requested in its name.
Source for all of it: [`apps/payment/docs/how-to/integrate-from-a-service.md`](../../apps/payment/docs/how-to/integrate-from-a-service.md).

| # | Item | Owner | Notes |
|---|---|---|---|
| 1 | S2S microservice name registered with `service-auth-provider-api` | IDAM / S2S team | Needed before any payment call authenticates |
| 2 | S2S name added to `trusted.s2s.service.names` in `ccpay-payment-app` | PR to `hmcts/ccpay-payment-app` | Also `TRUSTED_S2S_SERVICE_NAMES` in `charts/payment-api/values.yaml`, and bump `Chart.yaml` |
| 3 | S2S name added to **each environment's** Flux config | PR to `hmcts/cnp-flux-config` | The Flux value **replaces** the application default rather than extending it, and the per-environment lists are already out of step with each other. A caller trusted in AAT can be rejected in demo. Check every environment you deploy to, not the application default |
| 4 | GOV.UK Pay service account created | F&P Service Manager / PO | Name format `"HMCTS <Service Name>"`; WorldPay provider; Apple/Google Pay on |
| 5 | GOV.UK Pay test API key stored in the `ccpay-*` key vaults | F&P team | One test key covers demo, ITHC, perftest and AAT |
| 6 | Key mapped in `ccpay-payment-app`'s Helm chart and `application.properties` | PR to `hmcts/ccpay-payment-app` | `gov-pay-keys-<alias>` → `gov.pay.auth.key.<s2s_name>` |
| 7 | `ServiceToTokenMap` entry, if the Reference Data service name differs from the S2S name | PR to `hmcts/ccpay-payment-app` | Missing entry throws `PaymentServiceNotFoundException` |
| 8 | `hmcts_org_id` (Org/Service ID) configured in Reference Data | F&P team | Mandatory field on `POST /service-request` |
| 9 | Fee code and version approved and present in the Fees Register | Service management | Mandatory on the service request. **Do not hardcode a fee amount in either repo** |
| 10 | Barclaycard merchant ID configured | F&P team | Live only, not needed for lower environments |
| 11 | Finance Service Management engaged on income and accounting returns | Service team | Process, not config |
| 12 | The card page's **origin**, per environment, set as `PAYMENT_REDIRECT_ORIGINS` on this app | F&P team | This app's CSP names it in `form-action`; without it the browser silently refuses the hand-over from `POST /pay`. Origins only, comma-separated, no paths. Defaults to the API's own origin, which is where the mock serves its stand-in card page — so `yarn dev` and the e2e suite need nothing, and every real environment needs this |

### `ccd_case_number` — stubbed for now, still needs an answer

`POST /service-request` requires `ccd_case_number` and validates it as `^[0-9]{16}` — sixteen digits,
mandatory. **Deed-poll's persistence decision is relational, not CCD**, so there is no such number.

**Interim decision (2026-09-04): `deed-poll-api` generates a synthetic 16-digit reference** and uses it
for the service-request call. Two consequences that matter:

- **The synthetic reference is internal to `deed-poll-api` and never reaches this app.** It is not in
  the `openapi.yaml` contract and no page displays it. The citizen-facing reference is the
  `KBDP{year}-{serial}` number. Do not plumb the 16-digit value through the web tier "in case it is
  needed" — if Fees & Pay later dictate a different derivation, only the API changes.
- **It must be stable per application, not per payment attempt.** A retry after a failed card payment
  reuses the same service request, so a freshly generated number on each attempt would create orphaned
  service requests and break reconciliation.

Still to confirm with the Fees & Pay team, because a synthetic value may not survive their
reconciliation process even if it passes validation:

1. Whether a non-CCD service can be onboarded to Ways2Pay with a synthetic 16-digit reference, and
   whether they want any particular structure in it.
2. Whether deed-poll should hold a CCD case after all — the sister repo is separately exploring a
   decentralised CCD path, which may answer this for us.
3. The legacy `POST /card-payments` endpoint, which the docs steer new services away from and which
   carries the same field anyway.

None of this blocks this app, which only consumes `deed-poll-api`'s own contract.

## deed-poll-api

| Item | State |
|---|---|
| Repository | Exists (`hmcts/deed-poll-api`, created 2026-09-04) but **empty** — no commits, no default branch |
| Contract | Drafted in this repo at `libs/deed-poll-api-client/openapi.yaml` as the consumer's view. Needs agreeing with whoever implements the API, and should move to `deed-poll-api` or a shared location once that repo has content |
| Owner | Unconfirmed |
| Fee resolution | Assumed to live in the API, which returns an amount to display. Confirm |
| Reference numbers | Assumed generated by the API in the format `KBDP{year}-{serial}`. The format is load-bearing — a second *implementation* of the counter is safe, a second *format* is not |
| Application state on submit | Open: does an application become `Received` on submit, or only once paid? This app renders no confirmation for an unpaid application, which assumes the latter |
| Documents | Assumed to go through the API to CDAM on the decentralised path, matching the sister repo's decision. This app uploads to the API, never to CDAM directly |
| **Authenticating this app to the API** | **Outstanding.** `openapi.yaml` now requires a `ServiceAuthorization` header on every operation, because every one of them stores or returns an applicant's full personal data, allocates a legal reference or starts a payment — and a contract that specifies no security gets built with none. **The adapter does not yet send it:** a real S2S token is minted per call by `service-auth-provider-api`, not held as a static secret, so this needs a token provider in `libs/deed-poll-api-client` plus an S2S microservice name for `deed-poll-web` itself (item 1 above covers `deed-poll-api`, not this app). Until then the adapter talks only to the in-repo mock, which does not enforce the header. Do not close this by putting a static token in an environment variable |
| Application ids | Must be unguessable — the contract now says so. `GET /applications/{id}` returns the applicant's personal data, so a sequential id would make the store enumerable to any caller holding a token |

### Until it exists: the mock

`libs/deed-poll-api-client/src/mock` implements `openapi.yaml` in memory. `yarn mock:api` runs it on
port 3200, and `yarn dev` starts it alongside the web app. It is a stand-in for the contract, not a
prototype of the API: no database, no Fees & Pay call, no queue, and it forgets everything on restart.

Five fixtures cover the paths that are otherwise hard to reach — happy path, validation rejection,
payment success via a `pending` first poll, payment failure, and API unavailable. Switch between them
over HTTP (`POST /__mock/scenario`) so one test run can walk more than one, or start in one with
`DEED_POLL_API_MOCK_SCENARIO`. The fee it returns is deliberately a fake code and amount: the real
values are item 9 above, and a plausible-looking placeholder is the kind of thing that gets copied
into production config.

`libs/deed-poll-api-client/src/api/contract.test.ts` fails if `openapi.yaml` and the adapter disagree, so
the contract cannot drift from the code that consumes it while both are maintained here. (Since the flatten
there is also a `src/api/` at the repo root, which is this app's API *configuration* and something else
entirely.)

## Environment variables this app reads

Three arrive from the vault, because `charts/deed-poll-web/values.yaml` names them: `REDIS_URL`,
`SESSION_SECRET` and `APPLICATION_INSIGHTS_CONNECTION_STRING`. `WEB_PUBLIC_URL` is set directly by both
values templates. **The rest are set nowhere**, and every default below is a **local development** default —
so a deployed pod as the chart stands today talks to `http://localhost:3200` for the API. Setting the
remainder is chart work, and it is outstanding.

| Variable | Required where | Set in the chart? | Default | What it decides |
|---|---|---|---|---|
| `DEED_POLL_API_URL` | Every deployed environment | **no** | `http://localhost:3200` — the local mock | Base URL of `deed-poll-api`. Read in `src/api/deed-poll-api.ts` |
| `DEED_POLL_API_TIMEOUT_MS` | Optional | no | The adapter's own default | Per-call timeout. An unset or unparseable value falls back rather than becoming `NaN` |
| `WEB_PUBLIC_URL` | Every deployed environment | yes — `https://${SERVICE_FQDN}` in both values templates | Derived from `X-Forwarded-*` | Origin the card page returns the applicant to. See `src/payment/return-url.ts` for why deriving it is tolerable but not preferred. `src/deployment-chart.test.ts` asserts both templates set it, so the derived fallback is now the local path only |
| `PAYMENT_REDIRECT_ORIGINS` | Every deployed environment | **no** | The API's own origin | Origins the CSP names in `form-action`. See item 12 above — without it the browser silently refuses the hand-over from `POST /pay` |
| `SESSION_SECRET` | **Production, or the app refuses to boot** | yes — `web-session-secret` | A secret published in this repo | Signs the session cookie. `src/security/session.ts` throws at boot on a published placeholder |
| `GTM_CONTAINER_ID` | Any environment that wants analytics | **no** | Empty, so both GTM snippets stay off | Mapped in `config/custom-environment-variables.json`. `production.json` sets `gtm.enabled: true`, so this is the only thing standing between a deployed environment and loading GTM |
| `REDIS_URL` | Every deployed environment | yes — `redis-url`, except in preview, where the vault list drops that secret and the template sets the variable to the ephemeral subchart instead | `redis://localhost:6379` | Session store, and the only readiness check |
| `APPLICATION_INSIGHTS_CONNECTION_STRING` | Every deployed environment | yes — `app-insights-connection-string` | A placeholder, with `enabled: false` | Telemetry, into the App Insights resource all three deed-poll services share |
| `DEED_POLL_API_MOCK_PORT`, `DEED_POLL_API_MOCK_SCENARIO` | Dev and test only | no | `3200`, the happy path | The mock server. Never set in a deployed environment |

## Platform and deployment

**This section changed materially in the Jenkins cutover.** This repo owns no Terraform and no GitHub
Actions, so the Azure federated credentials and repository secrets the sister repo needed are **not
wanted here** — Jenkins authenticates as its own managed identity, and the resources are created by
`hmcts/deed-poll-infra`. Do not raise an `azure-github-federation-config` PR for this repo.

What is genuinely outstanding, in the order it has to happen:

| # | Item | Owner | Notes |
|---|---|---|---|
| 1 | **`hmcts/deed-poll-infra` applies at least once** | Deed-poll team | Creates the vault, App Insights and Redis. `web-session-secret` is **generated** there, not supplied by anyone. **Nothing enforces this ordering mechanically** — a deploy before it fails on a missing secret |
| 2 | **A `cnp-jenkins-config` entry for `hmcts/deed-poll-web`** | PR to `hmcts/cnp-jenkins-config` | Could not be raised before `Jenkinsfile_CNP` existed, which is why it had not been. That file now exists (`nodejs` / `deed-poll` / `web`), so this is unblocked and is the next external step |
| 3 | `deed-poll` Kubernetes namespace, and a HelmRelease | PR to `hmcts/cnp-flux-config` | Shared with the sister repo; which repo declares it was still unconfirmed there. Ask once, reuse the answer |
| 4 | Public-facing ingress, DNS and WAF | Platform | **This differs from the sister repo**, which is an internal caseworker service on `platform.hmcts.net`. A citizen-facing service needs a public hostname and WAF rules, so do not copy admin's ingress wholesale. Plan 04, and narrower than it was — the Terraform half belongs to `deed-poll-infra` |
| 5 | The remaining environment variables above set in the chart | Deed-poll team | In this repo, so not strictly external — listed here because a deploy that is otherwise green still points at `localhost:3200` without it |

Key vault naming: the vault is `deed-poll-{env}` — the **product**, not the component, because all three
deed-poll services read one vault. Well inside the 24-character cap.

[`PIPELINES.md`](PIPELINES.md) carries the in-repo gaps as well (`yarn test:functional` running nothing
until `deed-poll-api` deploys, and the bitnami chart repository).

## Content and policy

| Item | Notes |
|---|---|
| Welsh translation review | Pages ship machine-drafted `cy` from the start. The sister repo's process was a CSV of strings with per-string confidence, reviewed lowest-confidence first |
| Legal review of the citizenship derivation | Gates the NAT/MIN acceptance criteria. The harness asserts **structure only** — that a section is derived, shown and recorded — never that a date and place combination yields the legally correct section. Do not encode the legal mapping before sign-off |
| Fee amount and keywords approved | See item 9 above |
