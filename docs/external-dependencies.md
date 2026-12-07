# External dependencies

Things `deed-poll-web` needs that are **not code in this repo** and cannot be unblocked by writing
any. Each has an owner outside the team or a lead time measured in days. Start them in parallel with
the build; none of them blocks plan 01, which runs entirely against a mock.

The sister repo's experience is the reason this file exists: on `deed-poll-admin` the code reached
completion and then waited on IDAM registration and four Azure secrets that nobody had asked for
early enough.

**Two items are the ones most likely to be lost, so they are named up front.** Neither was changed by the
Jenkins cutover, and both are still owed:

- **Registering `deed_poll_web` with S2S** — `openapi.yaml` requires a `ServiceAuthorization` header on
  every operation. **The code half is done** (2026-09-21): the adapter sends the header whenever a token
  provider is configured, and `src/api/service-auth-token.ts` leases one. **The registration is raised as
  a draft** — see "How S2S registration actually works" below, because the route was unknown until
  2026-09-21 and three plausible-looking repos are the wrong answer. Until it merges the app runs with no
  provider and no header, which only the in-memory mock accepts. It cannot be closed with a static token in
  an environment variable.
- **The S2S variables set in the chart** — in this repo, so not external, but listed here because the
  provider is absent unless all three are set, and nothing yet fails startup when they are missing. See
  the environment table below and plan `fees-and-pay-2-web-cutover.md` Task 5.

## How S2S registration actually works

Recorded because this file called it an unidentified path for weeks, and because the three places a
reasonable person looks first are all the wrong answer.

**It is a pull request to [`hmcts/service-auth-provider-app`](https://github.com/hmcts/service-auth-provider-app),
which we raise ourselves** — not a ticket to IDAM. Specifically `charts/rpe-service-auth-provider/values.yaml`,
plus a bump to the **last** digit of that chart's `Chart.yaml` version (`0.3.138` → `0.3.139`, despite the
README saying "minor"):

```yaml
      - name: microservicekey-deed-poll-web     # kebab-case
        alias: microserviceKeys.deed_poll_web   # snake_case
```

Where it is **not**:

| Looks right | Why it is not |
|---|---|
| `platops/idam-access-config` | Its `services.yaml` is IDAM **OAuth2 clients** — `client_id`, `redirect_uris`. No TOTP secret, no S2S in the model. This is what `#993` registered for `deed-poll-admin` |
| `cnp-flux-config` `apps/rpe/rpe-service-auth-provider/` | Carries only an image tag and replica count |
| A match for a microservice name anywhere in flux | Those are **consumers** allowlisting trusted callers — a different change, e.g. the RAS allowlist |
| `hmcts/rpe-service-auth-provider` | Does not exist. The repo is `service-auth-provider-app` |

**The ordering is the trap.** The secret must be in *every* `s2s-{env}` vault **before** the PR is raised:
the PR template asks you to attest to it, and a merge publishes the chart and **auto-deploys to AAT and
production**. An entry whose vault secret is missing points the pod every CFT service authenticates through
at a secret that is not there.

**Do not run `./bin/set-secret-in-all-vaults` from this devcontainer.** It generates each secret with
`python3`, which is not installed, and it discards output and checks no exit codes — so it writes **empty**
secrets to all six vaults and says nothing. Replicate it instead: `head -c 10 /dev/urandom | base32` gives
exactly the 16-character unpadded BASE32 value, one per environment *and* per microservice, then
`az keyvault secret set … -o none` — without `-o none`, `az` echoes the secret into its own output.

**State as at 2026-09-21:** [`service-auth-provider-app#1140`](https://github.com/hmcts/service-auth-provider-app/pull/1140)
registers `deed_poll_web` **and** `deed_poll_api`, following `#1118`'s `pt_frontend`/`pt_api` precedent. It
is a **draft**, and will stay one until somebody with production access acts: `s2s-prod` is not visible from
any of our 40 subscriptions, so the two production secrets cannot be written here. The other five vaults —
`sandbox`, `demo`, `aat`, `perftest`, `ithc` — hold both secrets already, verified.

Afterwards the secret is copied into the product's own vault by Terraform, which is `deed-poll-infra` work:
a `data.azurerm_key_vault_secret` against `s2s-${var.env}` in resource group
`rpe-service-auth-provider-${var.env}`.

## Fees & Pay (Ways2Pay card payments)

`deed-poll-api` is the integrating service, not this app, so most of these are requested in its name.
Source for all of it: [`apps/payment/docs/how-to/integrate-from-a-service.md`](../../apps/payment/docs/how-to/integrate-from-a-service.md).

| # | Item | Owner | Notes |
|---|---|---|---|
| 1 | S2S microservice name registered with `service-auth-provider-api` | **Us**, by PR — not the IDAM team | **Raised 2026-09-21 as `service-auth-provider-app#1140`**, which registers `deed_poll_api` *and* `deed_poll_web`. Draft until the production secrets exist. Needed before any payment call authenticates. See "How S2S registration actually works" above — the owner column said IDAM for weeks and that was the reason this sat unstarted |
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
| 12 | The card page's **origin**, per environment, set as `PAYMENT_REDIRECT_ORIGINS` on this app | F&P team | Origins only, comma-separated, no paths, no wildcards. The list now has **two** consumers — the CSP's `form-action` *and* the server-side check `approvePaymentRedirect` makes on the API's `next_url` before writing the `303`. **There is no longer any fallback in a deployed environment** (changed 2026-09-21, plan decision 11): absent, every hand-over is refused and payment cannot complete, loudly and safely. Outside production it still falls back to the API's own origin, which is where the mock serves its stand-in card page, so `yarn dev` and the e2e suite need nothing. **Still owed, and the chart sets it nowhere** — so this is the one thing standing between a deployed pod and a working card journey once the API exists |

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
| Repository | **Well under way** — `hmcts/deed-poll-api` is a Spring Boot service with a green master build, caseworker and judicial APIs, and the whole referrals feature merged. *(This row said "empty, no commits" until 2026-09-21, which stopped being true within days of being written.)* |
| Contract | **Ownership has moved, and this repo has not caught up.** `libs/deed-poll-api-client/openapi.yaml` is still the consumer's hand-maintained view, but plan `fees-and-pay-2-web-cutover.md` decision 2 makes the API-published document the source of truth. `deed-poll-api` has no `docs/openapi/` yet, so there is nothing to vendor — which is exactly what gates the plan's Phase B |
| Owner | Unconfirmed |
| Fee resolution | Assumed to live in the API, which returns an amount to display. Confirm |
| Reference numbers | Assumed generated by the API in the format `KBDP{year}-{serial}`. The format is load-bearing — a second *implementation* of the counter is safe, a second *format* is not |
| Application state on submit | Open: does an application become `Received` on submit, or only once paid? This app renders no confirmation for an unpaid application, which assumes the latter |
| Documents | Assumed to go through the API to CDAM on the decentralised path, matching the sister repo's decision. This app uploads to the API, never to CDAM directly |
| **Authenticating this app to the API** | **The web half is code.** `openapi.yaml` requires a `ServiceAuthorization` header on every operation, because every one of them stores or returns an applicant's full personal data, allocates a legal reference or starts a payment. The adapter sends it whenever a provider is configured: `src/api/service-auth-token.ts` leases a token per expiry rather than holding a static secret, caches it, collapses concurrent refreshes, and returns a classified `auth` failure instead of throwing. Any 401 or 403 from the API is classified `auth` too, because the citizen presents no credential. **The producer half has to be evidenced separately, not inferred from this.** As of `deed-poll-api` `554fe49` (2026-10-20) a `citizenFilterChain` on `/citizen/**` answers 401 to a missing or unverifiable token and 403 to a verified service other than `deed_poll_web`. The draft operations (`/citizen/applications`) are merged and this contract follows them, but the producer's behaviour has not been evidenced against a deployed environment, and the 400, 404, 409 and 413 bodies were restated from source, not the published spec. The adapter now also sends the citizen's IDAM bearer. Registration with S2S was last recorded as the draft `service-auth-provider-app#1140` on 2026-09-21 (see "How S2S registration actually works" above), so recheck it before relying on it. See "Service authorization refusals (403)" below for the outstanding 403 body agreement and the undeclared 401. Do not close this by putting a static token in an environment variable |
| Application ids | Must be unguessable — the contract now says so. `GET /applications/{id}` returns the applicant's personal data, so a sequential id would make the store enumerable to any caller holding a token |

### Service authorization refusals (403)

Fortify instance `4F47787933A958FBC5680DF5E4F3136A` (rule `82967415-95DC-469D-BBE2-B333E9C1E2A6`, reported at
`openapi.yaml:19`) found operations inheriting the global `ServiceAuthorization` security without
declaring 403. All seven operations now reference `components.responses.Forbidden`, and
`contract.test.ts` requires that of every secured operation. Plan:
`docs/plans/completed/20261020-openapi-service-forbidden-response.md`.

- **The response is description-only on purpose.** The producer's refusal is the S2S library's
  `ServiceAuthFilter`, which sets the status and writes no body, and no agreement says otherwise. So the
  contract does not promise a body.
- **Still to agree with the API:** whether a refusal from an endpoint itself, rather than the filter,
  carries the existing `Problem` envelope. Do not borrow the staff `{ error: … }` shape the API documents
  for deed-poll-admin. That envelope does not cover `/citizen/**`.
- **This does not establish producer behaviour.** Documenting a 403 proves nothing about how the server
  authorises a request or sanitises its errors, and it validates no deployed service. The citizen
  endpoints do not exist yet, so the API agreement, a deployed-response check and the Fortify rescan all
  remain outstanding.
- **401 is separate, and also missing.** `components.responses.Unauthorized` exists, but no operation
  references it. Declaring it is follow-up work outside this finding.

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

**Substantially revised 2026-09-21**, when the chart stopped being nearly empty. Four now arrive from the
vault, because `charts/deed-poll-web/values.yaml` names them: `REDIS_URL`, `SESSION_SECRET`,
`APPLICATION_INSIGHTS_CONNECTION_STRING` and `S2S_SECRET`. `WEB_PUBLIC_URL` is set directly by both values
templates, and `DEED_POLL_API_URL`, `S2S_URL` and `S2S_MICROSERVICE` are set by `values.yaml` — so the old
warning that "a deployed pod talks to `http://localhost:3200`" no longer applies. **One is still set
nowhere: `PAYMENT_REDIRECT_ORIGINS`**, and it cannot be until the Fees & Pay team supplies the origins
(item 12 above).

Every default below is a **local development** default, and in a deployed environment most of them are now
unreachable: `assertDeployedConfiguration` (`src/deployed-configuration.ts`) runs in `createApp` and
**refuses to start the pod** when `NODE_ENV=production` and the API URL is absent or still the local mock,
S2S is unconfigured or half-configured, or `WEB_PUBLIC_URL` is absent or not https. It collects every
problem before throwing, so one restart names all of them. `PAYMENT_REDIRECT_ORIGINS` is deliberately
**not** one of those conditions — see the note under the table.

The four `S2S_*` variables have **no** default at all. Absent, the app has no token provider, sends no
`ServiceAuthorization` header, and only the in-memory mock would accept its calls — which is why their
absence is now a startup failure rather than a silent degradation. Set all three of URL, microservice and
secret together: two of the three throws, and did so even before the startup check existed.

| Variable | Required where | Set in the chart? | Default | What it decides |
|---|---|---|---|---|
| `DEED_POLL_API_URL` | Every deployed environment | **yes** — `values.yaml`, `http://deed-poll-api-{env}.service.core-compute-{env}.internal`; preview overrides it to AAT's | `http://localhost:3200` — the local mock | Base URL of `deed-poll-api`. Read in `src/api/deed-poll-api.ts`. The name **does not resolve yet** — it needs [`azure-platform-terraform#3161`](https://github.com/hmcts/azure-platform-terraform/pull/3161). That does not block this service's deploy the way it blocks admin's: web's only readiness check is Redis, so its pods go Ready regardless, and an unreachable API is an ordinary journey state the pages render as copy |
| `DEED_POLL_API_TIMEOUT_MS` | Optional | no | The adapter's own default | Per-call timeout. An unset or unparseable value falls back rather than becoming `NaN` |
| `S2S_URL` | Every deployed environment | **yes** — `values.yaml`, `http://rpe-service-auth-provider-{env}.service.core-compute-{env}.internal`; preview overrides it to AAT's, since S2S has no preview instance | none | `service-auth-provider-api`'s base URL. Read in `src/api/service-auth-token.ts`. **Not restricted to https** — S2S is cluster-internal over http in every CFT environment |
| `S2S_MICROSERVICE` | Every deployed environment | **yes** — `values.yaml`, `deed_poll_web`. Inert until `#1140` merges: leasing fails and every call answers `auth` | none | This app's registered S2S name. Validated as lower snake_case, because a hyphen is the usual mistake and S2S rejects it |
| `S2S_SECRET` | Every deployed environment | **yes** — `web-s2s-secret`, in both the `values.yaml` and the preview vault lists. Copied into `deed-poll-{env}` from the platform's `s2s-{env}` by `s2s.tf` in `deed-poll-infra` ([#18](https://github.com/hmcts/deed-poll-infra/pull/18)) | none | The base32 TOTP secret. Trimmed before use, because a vault secret arrives with a trailing newline often enough to matter — and the wrong one-time password that produces looks exactly like an unregistered microservice |
| `S2S_TIMEOUT_MS` | Optional | no | 5000 | Lease timeout. Shorter than the API's own, because leasing is a prerequisite rather than the work the applicant is waiting on |
| `WEB_PUBLIC_URL` | Every deployed environment | yes — `https://${SERVICE_FQDN}` in both values templates | Derived from `X-Forwarded-*` | Origin the card page returns the applicant to. See `src/payment/return-url.ts` for why deriving it is tolerable but not preferred. `src/deployment-chart.test.ts` asserts both templates set it, so the derived fallback is now the local path only |
| `PAYMENT_REDIRECT_ORIGINS` | Every deployed environment | **no, and this is the last one outstanding** | The API's own origin — **outside production only** | Origins the CSP names in `form-action`, *and* the list `approvePaymentRedirect` checks the API's `next_url` against. In production there is no fallback: absent, every hand-over is refused; set-but-unusable throws. A wildcard host is dropped at the single point both consumers read, because `https://*.payments.service.gov.uk` is a legal CSP source *and* parses as a URL, so the two consumers would otherwise disagree in the permissive direction. See item 12 above |
| `SESSION_SECRET` | **Production, or the app refuses to boot** | yes — `web-session-secret` | A secret published in this repo | Signs the session cookie. `src/security/session.ts` throws at boot on a published placeholder |
| `GTM_CONTAINER_ID` | Any environment that wants analytics | **no** | Empty, so both GTM snippets stay off | Mapped in `config/custom-environment-variables.json`. `production.json` sets `gtm.enabled: true`, so this is the only thing standing between a deployed environment and loading GTM |
| `REDIS_URL` | Every deployed environment | yes — `redis-url`, except in preview, where the vault list drops that secret and the template sets the variable to the ephemeral subchart instead | `redis://localhost:6379` | Session store, and the only readiness check |
| `APPLICATION_INSIGHTS_CONNECTION_STRING` | Every deployed environment | yes — `app-insights-connection-string` | A placeholder, with `enabled: false` | Telemetry, into the App Insights resource all three deed-poll services share |
| `DEED_POLL_API_MOCK_PORT`, `DEED_POLL_API_MOCK_SCENARIO` | Dev and test only | no | `3200`, the happy path | The mock server. Never set in a deployed environment |

### Why `PAYMENT_REDIRECT_ORIGINS` is not a startup condition

Task 5 of the Fees & Pay plan asks for it to be one, and it deliberately is not. The origins are item 12
above: owned per environment by the Fees & Pay team, never supplied, and not knowable here. Refusing to boot
without them would take the **whole service** down — every non-payment page included — to protect a payment
leg that cannot work until the API exists anyway. So the failure is scoped to payment instead:
`paymentRedirectOrigins` logs at boot, returns an empty list, and `approvePaymentRedirect` refuses every
destination.

**Make it a startup condition once the origins are charted.** At that point an absent value means a
misconfigured pod rather than an unanswered external dependency, and the trade reverses.

## Platform and deployment

**This section changed materially in the Jenkins cutover.** This repo owns no Terraform and no GitHub
Actions, so the Azure federated credentials and repository secrets the sister repo needed are **not
wanted here** — Jenkins authenticates as its own managed identity, and the resources are created by
`hmcts/deed-poll-infra`. Do not raise an `azure-github-federation-config` PR for this repo.

What is genuinely outstanding, in the order it has to happen:

| # | Item | Owner | Notes |
|---|---|---|---|
| 1 | ~~**`hmcts/deed-poll-infra` applies at least once**~~ | Deed-poll team | ✅ **done 2026-09-15.** The vault, App Insights, Postgres and Redis exist in AAT, and `web-session-secret` was **generated** there rather than supplied by anyone. Kept because the ordering it describes still binds every new environment: nothing enforces it mechanically, and a deploy before the apply fails on a missing secret |
| 2 | ~~**A `cnp-jenkins-config` entry for `hmcts/deed-poll-web`**~~ | PR to `hmcts/cnp-jenkins-config` | ✅ **done 2026-09-14**, and proved by master having built on 17 September. One PR covered all four repos rather than four requests |
| 3 | `deed-poll` Kubernetes namespace, and a HelmRelease | PR to `hmcts/cnp-flux-config` | Shared with the sister repo; which repo declares it was still unconfirmed there. Ask once, reuse the answer |
| 4 | Public-facing ingress, DNS and WAF | Platform | **This differs from the sister repo**, which is an internal caseworker service on `platform.hmcts.net`. A citizen-facing service needs a public hostname and WAF rules, so do not copy admin's ingress wholesale. Plan 04, and narrower than it was — the Terraform half belongs to `deed-poll-infra` |
| 5 | ~~The remaining environment variables above set in the chart~~ | Deed-poll team | ✅ **done 2026-09-21**, except `PAYMENT_REDIRECT_ORIGINS`, which is item 12 and not ours to supply. `DEED_POLL_API_URL`, `S2S_URL`, `S2S_MICROSERVICE` and the `web-s2s-secret` → `S2S_SECRET` mapping are all in `values.yaml`, with preview overriding the two URLs to AAT's. Kept because the *consequence* changed rather than went away: a deploy no longer points at `localhost:3200`, it now refuses to start if it would |
| 6 | The `web-s2s-secret` copy applied in `deed-poll-infra` | Deed-poll team | [`deed-poll-infra#18`](https://github.com/hmcts/deed-poll-infra/pull/18), open. Until it merges **and applies**, the chart names a secret the vault does not hold — and `getPropertiesVolumeSecrets` fails silently on that, so `S2S_SECRET` simply arrives unset and the pod refuses to start. Sequence it before the next deploy |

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
