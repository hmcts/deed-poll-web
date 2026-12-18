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
  the environment table below and plan `completed/fees-and-pay-2-web-cutover.md` Task 5.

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

## GOV.UK Pay (direct from `deed-poll-api`)

**Since 2026-12-08 `deed-poll-api` calls GOV.UK Pay directly** (Steve; ADR-0015 in deed-poll-documentation; plan
`docs/plans/completed/20261210-govuk-pay-cutover.md` here). There is no CFT Fees & Pay or Ways2Pay integration, so
the old onboarding list is gone. That covered `ccpay-payment-app` trust lists, `ccpay-*` key vaults, Reference Data
`hmcts_org_id`, the Fees Register and a synthetic 16-digit `ccd_case_number`. It is in this file's git history before
2026-12-10. This app holds no Pay key, fee or account identifier; it starts and reads payments through the api's
`/citizen/applications/{id}/payment` and submits through `…/submit`.

| Item | Owner | State |
|---|---|---|
| S2S names `deed_poll_web` and `deed_poll_api` | Us, by PR | `service-auth-provider-app#1140`. See "How S2S registration actually works" above |
| GOV.UK Pay service and API keys | Steve, in `deed-poll-api`'s vaults | Sandbox keys are in `deed-poll-aat`, `-demo`, `-ithc` and `-perftest` (2026-12-09). The **live account and key for prod are outstanding** (GOV.UK Pay's go-live process) |
| The fee | Delivery Manager, in admin | `deed-poll-api`'s `feeAmountPence` process setting. Never in this repo |
| The return URL | `deed-poll-api`'s chart | `CITIZEN_PAYMENT_RETURN_URL` is `https://deed-poll-web.{env}.platform.hmcts.net/payment-return` outside prod (deed-poll-api#306), and the api appends `/{draftId}`. **Empty in prod** until this app has a prod host |
| **The card page origin**, set as `PAYMENT_REDIRECT_ORIGINS` on this app | Deed-poll team | ✅ **Resolved 2026-12-10, to be confirmed against the first real `nextUrl` in AAT** (plan decision 10). GOV.UK Pay's card pages are on `https://card.payments.service.gov.uk` for sandbox and live alike. `values.yaml` sets it for every environment Flux deploys (AAT, demo, ITHC), which until 2026-12-11 it did not, so every hand-over there was refused; `values.aat.template.yaml` and `values.preview.template.yaml` set it for the Jenkins deploys, and `src/deployment-chart.test.ts` pins all three. **Production renders it empty**, so it refuses every redirect until a live key exists. The list has two consumers: the CSP's `form-action`, and the server-side check `approvePaymentRedirect` makes on the api's `nextUrl` before writing the `303`. Outside production an absent value falls back to the api's own origin, which is where the mock serves its stand-in card page, so `yarn dev` and the e2e suite need nothing |

## deed-poll-api

| Item | State |
|---|---|
| Repository | **Well under way** — `hmcts/deed-poll-api` is a Spring Boot service with a green master build, caseworker and judicial APIs, and the whole referrals feature merged. *(This row said "empty, no commits" until 2026-09-21, which stopped being true within days of being written.)* |
| Contract | `libs/deed-poll-api-client/openapi.yaml` restates the api's citizen operations. Since plan `20261210-govuk-pay-cutover.md` the source of truth for the payment and submit operations is the pinned copy of deed-poll-api's own generated document, `docs/plans/20261210-govuk-pay-api-contract.json` (`81f91e06`); the published copy in hmcts/cnp-api-docs predates the citizen paths. `contract.test.ts` pins the adapter to `openapi.yaml` both ways |
| Owner | Unconfirmed |
| **Deploy order: the dashboard** | **deed-poll-api phase 3a first** (`hmcts/deed-poll-api` `docs/plans/20261214-citizen-3a-api-dashboard.md`, hmcts/deed-poll-api#312). "Your applications" (plan `20261214-citizen-3b-dashboard.md`) lists with `GET /citizen/applications?include=submitted` and reads `status`, `action`, `deletable` and `paid` on each item, and handles the `HOLDS_PAYMENT` 409 on delete; all of these are phase 3a. It was built and tested against the mock, which implements that branch's contract (`docs/plans/20261214-citizen-3b-api-contract.json`). Against an api without phase 3a the list fails the wire schema, so the dashboard shows "Sorry, there is a problem" and a sign-in falls back to the start of a new application |
| **Deploy order: next-step timing** | **deed-poll-api phase 4a first** (`hmcts/deed-poll-api` `docs/plans/completed/20261214-citizen-4a-api-next-step-timing.md`, hmcts/deed-poll-api#313, stacked on #312). Each list item's `next_step` (null or `{ usual_days, longer_than_usual }`, schema `CitizenNextStep`, contract `docs/plans/20261214-citizen-4b-api-contract.json`) puts one line on a card on "Your applications" (plan `20261214-citizen-4b-next-step-timing.md`). The api generator writes the nullable reference as `{"type": "null", "$ref": ...}`; `openapi.yaml` restates it as a nullable object (`allOf` of `CitizenNextStep` with `nullable: true`, the form it uses for `citizenship`). `next_step` is not required, so an api without phase 4a omits it and the cards show no line rather than failing |
| Fee resolution | **Answered:** the api holds the fee and the GOV.UK Pay key, and GOV.UK Pay's card page shows the amount. This app shows no fee and holds no fee code or amount (plan `20261210-govuk-pay-cutover.md`) |
| Reference numbers | Assumed generated by the API in the format `KBDP{year}-{serial}`. The format is load-bearing — a second *implementation* of the counter is safe, a second *format* is not |
| Application state on submit | **Answered:** the citizen pays first, and `POST /citizen/applications/{id}/submit` answers 402 for a draft whose payment is not `success`. This app submits only from the payment return route, once the api reports the payment `success` |
| Representative branches | **Blocking merge of plan `20261213-representative-branches.md`:** this app serves `/legalrepresentative` and `/consentlettertolodgeonbehalfofanadult`, and depends on deed-poll-api's plan `20261213-citizen-representative-branches.md` being deployed to AAT and demo. Submit must accept the legal-rep and on-behalf branches, and `POST /citizen/applications/{id}/payment` must answer 400 (`ValidationProblem`) for a draft that would not become a case. That 400 is in `openapi.yaml` from the api's plan, not from evidence against a deployed environment |
| Minor journey | **Blocking merge of plan `20261214-citizen-minor-journey.md`:** this app serves the minor journey (`/parentsdetails` to `/supporting-documents-if-applying-to-change-the-name-of-a-minor`, plus `/apply-as-an-adult`), and depends on deed-poll-api's minor-journey plan (`api-20261214-citizen-minor-journey.md`) being deployed to AAT and demo. That plan must make submit and payment start accept a Minor draft, work out the minor's age from `minorsdateofbirthandstatus_date_1` (today's Europe/London date; a birthday counts on the day; 29 February counts as 1 March in a common year), require `minorsconsentletter_multiupload_1` for a 16- or 17-year-old, refuse a married minor, and add `minorsconsentletter_multiupload_1` to `EvidenceField`. Without it, the upload on `/minorsconsentletter` is refused as "not available", and any other minor passes every page and is then refused at payment start (400, shown as check your answers' generic validation copy). The field list the web sends is in the plan's "Dependencies" table |
| Documents | **Built here, depends on deed-poll-api phase 5a** (hmcts/deed-poll-api `docs/plans/20261214-citizen-5a-api-evidence-uploads.md`, hmcts/deed-poll-api#315; contract pinned as `docs/plans/20261214-citizen-5b-api-contract.json`). The api stores each file through CDAM on the decentralised path; this app sends it to the api as it is attached (`POST /citizen/applications/{id}/documents`), deletes it there on remove, and rebuilds the held files from `GET /citizen/applications/{id}/documents` when a draft is opened (plan `20261214-citizen-5b-web-evidence-uploads.md`). It never talks to CDAM. **Deploy order:** 5a first, and the api's `DOCUMENT_STAGING_ENABLED` switched on per environment by a flux change (off by default). Demo cannot enable it: staging requires CDAM and demo uses the filesystem store. With it off the api answers 503 `DOCUMENT_UPLOAD_UNAVAILABLE`, and against that or an api without 5a every upload answers "Sorry, we cannot accept files at the moment", nothing is held, and the upload gate (plan `20261213-upload-evidence-gate.md`) still stops the application at check your answers. Also to confirm: the api answers the submit replay on the return route's `replayed` path only for a draft already submitted |
| Court consideration | **Blocking merge of plan `20261218-citizen-court-consideration.md`: hmcts/deed-poll-api#319 on AAT and demo first** (`hmcts/deed-poll-api` `docs/plans/completed/20261217-citizen-court-consideration.md`). This app asks `/courtconsideration` (`courtconsideration_checkboxes_1`, codes `NonPublication`, `DomesticAbuse`, `SeparatedOrEstranged`, `DeclarantRequirementsNotMet`, `Other`, `None`; `courtconsideration_textarea_1`, at most 1,000 characters by the api's count) and offers `/courtconsiderationdocuments` (`courtconsiderationdocuments_multiupload_1`, optional). Against an api without #319 an upload on that field is refused as not one of the fields, and payment start and submit refuse the text as not part of the application, so a citizen who ticks a reason cannot pay. The api accepts a draft with no answer to the question, so the api may deploy ahead of this app |
| **Authenticating this app to the API** | **The web half is code.** `openapi.yaml` requires a `ServiceAuthorization` header on every operation, because every one of them stores or returns an applicant's full personal data, allocates a legal reference or starts a payment. The adapter sends it whenever a provider is configured: `src/api/service-auth-token.ts` leases a token per expiry rather than holding a static secret, caches it, collapses concurrent refreshes, and returns a classified `auth` failure instead of throwing. Any 401 or 403 from the API is classified `auth` too, because the citizen presents no credential. **The producer half has to be evidenced separately, not inferred from this.** As of `deed-poll-api` `554fe49` (2026-10-20) a `citizenFilterChain` on `/citizen/**` answers 401 to a missing or unverifiable token and 403 to a verified service other than `deed_poll_web`. The draft operations (`/citizen/applications`) are merged and this contract follows them, but the producer's behaviour has not been evidenced against a deployed environment, and the 400, 404, 409 and 413 bodies were restated from source, not the published spec. The adapter now also sends the citizen's IDAM bearer. Registration with S2S was last recorded as the draft `service-auth-provider-app#1140` on 2026-09-21 (see "How S2S registration actually works" above), so recheck it before relying on it. See "Service authorization refusals (403)" below for the outstanding 403 body agreement and the undeclared 401. Do not close this by putting a static token in an environment variable |
| Application ids | Must be unguessable — the contract now says so. `GET /citizen/applications/{id}` returns the applicant's personal data, so a sequential id would make the store enumerable. The api also scopes every citizen operation to its owner and answers 404 for anyone else's draft, which is what the payment return route relies on |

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

Its fixtures cover the paths that are otherwise hard to reach — among them happy path, validation
rejection, payment success after two `started` reads, payment failure, payment pending (stays `started`
until told otherwise) and API unavailable; `libs/deed-poll-api-client/src/mock/fixtures.ts` has the full
list. Switch between them over HTTP (`POST /__mock/scenario`) so one test run can walk more than one, or
start in one with `DEED_POLL_API_MOCK_SCENARIO`. `POST /__mock/seed` with `{"applications": [...]}` stages named seed
fixtures (`MOCK_SEED_APPLICATIONS` in `fixtures.ts`: drafts, a paid draft, a submitted application) for the next citizen
to call, because the mock cannot know a test sign-in's bearer. A submitted application stays listed under
`include=submitted` with an api-style status, and deleting a draft whose payment was or may be taken answers 409
`HOLDS_PAYMENT`. The payment operations speak the api's citizen contract:
starting a payment answers a `nextUrl` to a stand-in card page, submit answers 402 until the payment is
`success` and replays the same reference with a 200, and the payment routes answer 404 once a draft is
submitted. It holds no fee: the api's GOV.UK Pay page shows the amount, and no fee code or amount belongs
in this repo. The mock never answers 400 at payment start: that refusal is the api's own check, covered by
`startPayment`'s test against a raw server in `client.test.ts` and by the page tests in `check-answers.test.ts`
and `pay-for-application.test.ts`.

The citizen document routes (`POST`/`GET /citizen/applications/{id}/documents`,
`DELETE /citizen/applications/{id}/documents/{documentId}`) hold metadata only: the bytes are counted, then dropped.
They enforce the api's limits (10 files per field, 7 MB per file, and per-draft and per-citizen totals) with its
`DOCUMENT_*` codes, scoped to the owner. `POST /__mock/refuse-upload` with `{"code": "<DOCUMENT_CODE>"}` makes the
next upload answer that refusal, once. A citizen's fourth open draft answers 409 `TOO_MANY_DRAFTS`, as the api does,
so a local run that starts more than three applications against one mock needs `POST /__mock/reset` between them.

`libs/deed-poll-api-client/src/api/contract.test.ts` fails if `openapi.yaml` and the adapter disagree, so
the contract cannot drift from the code that consumes it while both are maintained here. (Since the flatten
there is also a `src/api/` at the repo root, which is this app's API *configuration* and something else
entirely.)

## Environment variables this app reads

**Substantially revised 2026-09-21**, when the chart stopped being nearly empty. Four now arrive from the
vault, because `charts/deed-poll-web/values.yaml` names them: `REDIS_URL`, `SESSION_SECRET`,
`APPLICATION_INSIGHTS_CONNECTION_STRING` and `S2S_SECRET`. `WEB_PUBLIC_URL` is set directly by both values
templates, and `DEED_POLL_API_URL`, `S2S_URL` and `S2S_MICROSERVICE` are set by `values.yaml` — so the old
warning that "a deployed pod talks to `http://localhost:3200`" no longer applies. `PAYMENT_REDIRECT_ORIGINS`
is set by the AAT and preview templates to GOV.UK Pay's card origin since 2026-12-10, and deliberately by
nothing that production reads (item 12 above).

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
| `WEB_PUBLIC_URL` | Every deployed environment | yes — `https://${SERVICE_FQDN}` in both values templates | none | The service's public origin. It no longer builds the payment return URL: that is `deed-poll-api`'s own configuration, which appends `/{draftId}` (plan `20261210-govuk-pay-cutover.md` decision 4). Kept because `assertDeployedConfiguration` requires it, and `src/deployment-chart.test.ts` asserts both templates set it |
| `PAYMENT_REDIRECT_ORIGINS` | Every deployed environment that takes a payment | yes in AAT and preview — `https://card.payments.service.gov.uk`; **not in production**, deliberately | The api's own origin — **outside production only** | Origins the CSP names in `form-action`, *and* the list `approvePaymentRedirect` checks the api's `nextUrl` against. In production there is no fallback: absent, every hand-over is refused; set-but-unusable throws. A wildcard host is dropped at the single point both consumers read, because `https://*.payments.service.gov.uk` is a legal CSP source *and* parses as a URL, so the two consumers would otherwise disagree in the permissive direction. See item 12 above |
| `SESSION_SECRET` | **Production, or the app refuses to boot** | yes — `web-session-secret` | A secret published in this repo | Signs the session cookie. `src/security/session.ts` throws at boot on a published placeholder, or one shorter than 32 characters |
| `GTM_CONTAINER_ID` | Any environment that wants analytics | **no** | Empty, so both GTM snippets stay off | Mapped in `config/custom-environment-variables.json`. `production.json` sets `gtm.enabled: true`, so this is the only thing standing between a deployed environment and loading GTM. The CSP allows Google's origins only when it is set too |
| `REDIS_URL` | Every deployed environment | yes — `redis-url`, except in preview, where the vault list drops that secret and the template sets the variable to the ephemeral subchart instead | `redis://localhost:6379` | Session store, and the only readiness check |
| `APPLICATION_INSIGHTS_CONNECTION_STRING` | Every deployed environment | yes — `app-insights-connection-string` | A placeholder, with `enabled: false` | Telemetry, into the App Insights resource all three deed-poll services share |
| `DEED_POLL_API_MOCK_PORT`, `DEED_POLL_API_MOCK_SCENARIO` | Dev and test only | no | `3200`, the happy path | The mock server. Never set in a deployed environment |

### Why `PAYMENT_REDIRECT_ORIGINS` is not a startup condition

Task 5 of the old Fees & Pay plan asked for it to be one, and it deliberately is not. AAT and preview now
chart it (item 12 above), but production deliberately does not, because there is no live GOV.UK Pay key
yet. Refusing to boot without it would take the **whole service** down — every non-payment page included —
to protect a payment leg that cannot work there anyway. So the failure is scoped to payment instead:
`paymentRedirectOrigins` logs at boot, returns an empty list, and `approvePaymentRedirect` refuses every
destination.

**Make it a startup condition once production charts it.** At that point an absent value means a
misconfigured pod rather than an environment that is not taking payments, and the trade reverses.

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
| 5 | ~~The remaining environment variables above set in the chart~~ | Deed-poll team | ✅ **done 2026-09-21**. `PAYMENT_REDIRECT_ORIGINS` followed on 2026-12-10 in AAT and preview (item 12). `DEED_POLL_API_URL`, `S2S_URL`, `S2S_MICROSERVICE` and the `web-s2s-secret` → `S2S_SECRET` mapping are all in `values.yaml`, with preview overriding the two URLs to AAT's. Kept because the *consequence* changed rather than went away: a deploy no longer points at `localhost:3200`, it now refuses to start if it would |
| 6 | The `web-s2s-secret` copy applied in `deed-poll-infra` | Deed-poll team | [`deed-poll-infra#18`](https://github.com/hmcts/deed-poll-infra/pull/18), open. Until it merges **and applies**, the chart names a secret the vault does not hold — and `getPropertiesVolumeSecrets` fails silently on that, so `S2S_SECRET` simply arrives unset and the pod refuses to start. Sequence it before the next deploy |

Key vault naming: the vault is `deed-poll-{env}` — the **product**, not the component, because all three
deed-poll services read one vault. Well inside the 24-character cap.

[`PIPELINES.md`](PIPELINES.md) carries the in-repo gaps as well (`yarn test:functional` running nothing
until `deed-poll-api` deploys, and the bitnami chart repository).

## Content and policy

| Item | Notes |
|---|---|
| Welsh translation review | Pages ship machine-drafted `cy` from the start. The sister repo's process was a CSV of strings with per-string confidence, reviewed lowest-confidence first. The payment pages' strings from plan `20261210-govuk-pay-cutover.md` are listed under "Welsh strings awaiting review" below |
| Legal review of the citizenship derivation | Gates the NAT/MIN acceptance criteria. The harness asserts **structure only** — that a section is derived, shown and recorded — never that a date and place combination yields the legally correct section. Do not encode the legal mapping before sign-off |
| Fee amount and keywords approved | See item 9 above |

### Welsh strings awaiting review

Machine-drafted with plan `20261210-govuk-pay-cutover.md` (decision 9). The English is itself to be
fine-tuned in AAT, so review the Welsh once it settles.

| Page | `en` | `cy` |
|---|---|---|
| `/payment-failed` | Your payment was not taken | Ni chymerwyd eich taliad |
| `/payment-failed` | You have not been charged. Your answers are saved. | Nid ydych wedi cael eich codi. Mae eich atebion wedi'u cadw. |
| `/payment-failed` | Try again | Rhowch gynnig arall arni |
| `/payment-pending` | We are still checking your payment | Rydym yn dal i wirio eich taliad |
| `/payment-pending` | Your application has not been sent yet. | Nid yw eich cais wedi'i anfon eto. |
| `/payment-pending` | Do not pay again. This usually takes a few minutes. | Peidiwch â thalu eto. Fel arfer, mae hyn yn cymryd ychydig funudau. |
| `/payment-pending` | This page will check again automatically. | Bydd y dudalen hon yn gwirio eto yn awtomatig. |
| `/payment-pending` | Check again | Gwirio eto |
| `/payment-unavailable` | Sorry, you cannot pay at the moment | Mae'n ddrwg gennym, ni allwch dalu ar hyn o bryd |
| `/payment-unavailable` | Your answers are saved. Try again later. | Mae eich atebion wedi'u cadw. Rhowch gynnig arall arni yn nes ymlaen. |
| `/payment-problem` | Sorry, there is a problem with your application | Mae'n ddrwg gennym, mae problem gyda'ch cais |
| `/payment-problem` | Do not pay again. Contact us and give the date you paid. | Peidiwch â thalu eto. Cysylltwch â ni a rhowch y dyddiad y gwnaethoch dalu. |
| `/payment-problem` | Send us a message | Anfonwch neges atom |
| `/payment-problem` | Telephone | Ffôn |

Untranslated, English in `cy` and marked `TODO(welsh)` (plan `20261213-upload-evidence-gate.md`):

| Page | `en` |
|---|---|
| `/check-answers` | This service cannot receive documents online yet. Your application has not been sent and no payment has been taken. Contact us to find out how to apply. |
| `/check-answers` | You cannot send this application online yet |
| `/application-not-sent` | Your application has not been sent |
| `/application-not-sent` | This service cannot receive documents online yet, so we have not sent your application. |
| `/application-not-sent` | If you have paid, do not pay again. Contact us and give the date you paid. |

### Welsh strings awaiting translation (plan 20261214-citizen-3b-dashboard)

Every new string ships with the English in `cy` (the plan's decision 6). Nothing here has been translated.

| Page | `en` | `cy` |
|---|---|---|
| `/applications` | Your applications | awaiting translation |
| `/applications` | New application | awaiting translation |
| `/applications` | In progress | awaiting translation |
| `/applications` | We need you to confirm | awaiting translation |
| `/applications` | We need more information | awaiting translation |
| `/applications` | Received | awaiting translation |
| `/applications` | Being considered | awaiting translation |
| `/applications` | Sign and return your deed poll | awaiting translation |
| `/applications` | Being enrolled | awaiting translation |
| `/applications` | Enrolled | awaiting translation |
| `/applications` | Returned | awaiting translation |
| `/applications` | Reference | awaiting translation |
| `/applications` | Submitted | awaiting translation |
| `/applications` | Started | awaiting translation |
| `/applications` | Saved until | awaiting translation |
| `/applications` | You've paid. Continue to send your application. | awaiting translation |
| `/applications` | Continue | awaiting translation |
| `/applications` | Delete | awaiting translation |
| `/applications` | You have no applications. | awaiting translation |
| `/applications` | Start a new application | awaiting translation |
| `/applications` | Applications you made by post are not shown here. To ask about one, contact the court. | awaiting translation |
| `/applications` | Send us a message | Anfonwch neges atom (as `/payment-problem`) |
| `/applications` | Telephone | Ffôn (as `/payment-problem`) |
| `/applications` | Sorry, there is a problem with the service | awaiting translation |
| `/applications` | We could not show your applications. Try again later. | awaiting translation |
| `/applications` | Success | awaiting translation |
| `/applications` | Application deleted | awaiting translation |
| `/applications` | There is a problem | awaiting translation |
| `/applications` | This application has a payment and cannot be deleted | awaiting translation |
| `/applications` | This step usually takes about 1 day. | awaiting translation (plan 20261214-citizen-4b-next-step-timing) |
| `/applications` | This step usually takes about N days. | awaiting translation (plan 20261214-citizen-4b-next-step-timing) |
| `/applications` | This is taking longer than usual. | awaiting translation (plan 20261214-citizen-4b-next-step-timing) |
| `/applications/{id}/delete` | Are you sure you want to delete this application? | awaiting translation |
| `/applications/{id}/delete` | New application | awaiting translation |
| `/applications/{id}/delete` | Yes, delete it | awaiting translation |
| `/applications/{id}/delete` | Cancel | awaiting translation |
| Header, every page when signed in | Your applications | awaiting translation |

### Welsh strings awaiting translation (5b)

Plan `20261214-citizen-5b-web-evidence-uploads.md` decision 10: every new or changed string ships with the English in
`cy`, marked `// TODO(welsh)`. The machine-drafted Welsh the format line and the type refusal had before was dropped
because it named the old types.

| Page | `en` | `cy` |
|---|---|---|
| `/ajuploadsupporting`, `/consentlettertolodgeonbehalfofanadult` | You can upload PDF, JPG, PNG, TIFF or Word (.docx) files. | awaiting translation |
| `/ajuploadsupporting`, `/consentlettertolodgeonbehalfofanadult` | The file must be a PDF, JPG, PNG, TIFF or Word (.docx) file | awaiting translation |
| `/ajuploadsupporting`, `/consentlettertolodgeonbehalfofanadult` | The selected file could not be checked. Upload a PDF, JPG, PNG, TIFF or Word (.docx) file that is not password protected. | awaiting translation |
| `/ajuploadsupporting`, `/consentlettertolodgeonbehalfofanadult` | You have uploaded as much as you can for your applications. Remove a file you do not need, or delete an application you are not using. | awaiting translation |
| `/ajuploadsupporting`, `/consentlettertolodgeonbehalfofanadult` | Sorry, we cannot accept files at the moment. Try again later. | awaiting translation |
| `/ajuploadsupporting`, `/consentlettertolodgeonbehalfofanadult` | We could not remove the file. Try again. | awaiting translation |
| `/applications` | You already have 3 applications in progress. Finish or delete one before you start another. | awaiting translation |

### Welsh strings awaiting translation (minor journey)

Plan `20261214-citizen-minor-journey.md` decision 15: every new string ships with the English in `cy`, marked
`// TODO(welsh)`. The plan added 98 markers, and the comments in `src/pages/(journey)/` are the authoritative list. Strings reused verbatim from an
existing page carry that page's Welsh and are not listed: the address part labels and errors from `/legalrepresentative`,
the upload strings from `/consentlettertolodgeonbehalfofanadult`, Yes/No, "Declaration" and the date part labels. Every
page's required-field and 100-character errors follow the labels listed here.

| Page | `en` | `cy` |
|---|---|---|
| `/parentsdetails` | Name of person with parental responsibility; Enter the name of the person submitting the application.; Forenames; Middle names (optional) and its hint; Surname; What is your relationship to the minor? and its hint; Address (legend and "Enter your address"); Is there more than one person with parental responsibility?; their errors | awaiting translation |
| `/additionalparentdetails` | Additional parent or guardian; Additional parent or guardian's forenames / middle names (optional) / surname; What is their relationship to the minor?; both hints; their errors | awaiting translation |
| `/minorsnewname` | Minor's new name in full; Minor's new forenames / middle names (optional) / surname; the middle names hint; their errors | awaiting translation |
| `/minorsoldname` | Minor's old name in full; Minor's old forenames / middle names (optional) / surname; the middle names hint; their errors | awaiting translation |
| `/minorsmaritalstatus` | Minor's marital status; its hint; its error; "You will be directed to complete an adult application" | awaiting translation |
| `/apply-as-an-adult` | You need to make an adult application; the reason; the warning that starting again deletes the answers; Start an adult application | awaiting translation |
| `/minorsdateofbirthandstatus` | Minor's date of birth; For example, 27 3 2015; its required, real-date, past-date and under-18 errors | awaiting translation |
| `/minorsconsentletter` | Minor's letter of consent; the intro, witness and whole-letter paragraphs; Include 'Minor consent letter' in the name of the documents.; the 5b format line and refusals (as in the 5b table) | awaiting translation |
| `/ajnationality`, `/naturalisation`, `/placeofbirth`, `/parentstatusatbirth`, `/cannot-use-this-service` (minor copy) | the title, legend or label, hint and error naming the minor; the `/cannot-use-this-service` sentence "From what you have told us about where and when the minor was born, the minor may not be in one of those groups." | awaiting translation |
| `/citizenshipsection` (minor copy) | The minor's citizenship under the British Nationality Act 1981; the determined and undetermined sentences; all 13 basis sentences naming the minor | awaiting translation |
| `/onbehalfofminordeclaration` | Make a declaration on behalf of the minor; the four statements; the declaration sentence; its error | awaiting translation |
| `/supporting-documents-if-applying-to-change-the-name-of-a-minor` | Supporting documents for a minor; Upload the minor's supporting documents on the next page.; Supporting documents; the documents list, including the citizenship-evidence item (MIN-5); Marital or relationship status of parent and its list; the translations and privacy lines | awaiting translation |
| `/check-answers` | the 19 minor row labels (`parentsdetails_*` to `minorsconsentletter_multiupload_1`); the six minor section headings; the minor overrides "Minor's nationality", "Minor's certificate of naturalisation or registration", "Minor's country of birth", "Parent's status when the minor was born" and the no-citizenship-section blocker naming the minor | awaiting translation |

### Welsh strings awaiting translation (court consideration)

Plan `20261218-citizen-court-consideration.md`: every new or changed string ships with the English in `cy`, marked
`// TODO(welsh)`. The plan added 16 markers; the comments in `src/pages/(journey)/` and
`src/journey/court-consideration-options.ts` are the authoritative list. The upload page reuses the other upload pages'
Welsh for its label, headings, buttons, the empty and unreadable refusals and the file-count refusal, and these are not
listed.

| Page | `en` | `cy` |
|---|---|---|
| `/courtconsideration` | Is there anything you want the court to consider?; Select all that apply.; the six options and "or", with the minor's three overrides (`src/journey/court-consideration-options.ts`); Tell us more and its hint; the four errors (nothing ticked or an unknown code, "No" with a reason, no text, over 1,000 characters) | awaiting translation |
| `/courtconsiderationdocuments` | Upload evidence for your request to the court; This is optional. You can continue without uploading anything.; the intro, and the minor's intro; the 5b format line; the disallowed-type, unreadable-content, storage-limit and upload-unavailable refusals; We could not remove the file. Try again. | awaiting translation |
| `/ajuploadsupportinginfo`, `/supporting-documents-if-applying-to-change-the-name-of-a-minor` | the Gazette line ("if you think publishing your name change in The Gazette will put you in danger, you can tell us about it later in this application", and the minor's wording). The adult page's previous Welsh line was replaced by the English | awaiting translation |
| `/check-answers` | Anything for the court to consider; What you want the court to consider; Evidence for the court | awaiting translation |
