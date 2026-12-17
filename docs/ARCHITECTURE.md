# Architecture

`deed-poll-web` is the public-facing **"Change your name by deed poll"** service: an Express 5 +
Nunjucks server-rendered application on the GOV.UK Design System, deployed to AKS as a single component.

It is a **frontend calling an API**. It holds no database, and the citizen signs in with HMCTS IDAM (ADR-0011,
`docs/plans/20261201-citizen-sign-in.md`). Everything an
applicant enters is saved in a draft at `deed-poll-api`, page by page, through one adapter; the session holds only the id
of the open draft. See [`../CLAUDE.md`](../CLAUDE.md) for the architecture decisions and
[`conformance.md`](conformance.md) for how the rebuild is measured against the captured spec.

## Shape

```
┌──────────────────────────────────────────────────────────────────┐
│                          Citizen's browser                       │
└──────────────────────────────┬───────────────────────────────────┘
                               │ HTTPS, signed in with IDAM
┌──────────────────────────────┴───────────────────────────────────┐
│  deed-poll-web  (this repo — one image, one chart, port 3000)     │
│                                                                   │
│  src/pages/          simple-router file routes                    │
│  src/journey/        Express glue: createJourneyPage, page copy    │
│  src/payment/        start a payment, hand-over, and the return    │
│  src/security/       CSRF, session, rate limit, multipart          │
│  src/submission/     submit the paid draft, double-submit latch    │
│  src/dashboard/      Your applications: paths, session save        │
│                                                                   │
│  libs/deed-poll-journey     the journey as data: fields,          │
│                             validation, branching, summary         │
│  libs/deed-poll-api-client  openapi.yaml + the ONE adapter         │
└───────────┬────────────────────────────────────┬─────────────────┘
            │ session read/write                 │ HTTP, ServiceAuthorization
┌───────────┴──────────┐          ┌──────────────┴──────────────────┐
│  Redis               │          │  deed-poll-api  (does not exist  │
│  the only runtime    │          │  yet — an in-memory mock stands  │
│  dependency          │          │  in on :3200)                    │
└──────────────────────┘          │                                  │
                                  │  owns: persistence, references,  │
                                  │  fee resolution, GOV.UK Pay,     │
                                  │  documents to CDAM               │
                                  └──────────────────────────────────┘
```

There is no data layer in this diagram on purpose. No PostgreSQL, no ORM, no migrations. The template
this repo was scaffolded from had all three, and they were deleted — see
[`plans/jenkins-pipeline-cutover.md`](plans/jenkins-pipeline-cutover.md).

## Repository layout

One application at the repo root, plus a `libs/` workspace:

```
deed-poll-web/
├── src/                        # the application
│   ├── app.ts                  # composition root: middleware order, asset entries, chart path
│   ├── server.ts               # listen, then fault handlers and graceful shutdown (server-lifecycle.ts)
│   ├── api/                    # deed-poll-api configuration (base URL, timeout)
│   ├── journey/                # Express glue for journey pages
│   ├── payment/                # payment start, hand-over, return, status, destination
│   ├── auth/                       # IDAM sign-in, guarded session store, session lifetime, require-citizen
│   ├── analytics/              # whether GTM is on (enabled and a container id), which the CSP follows
│   ├── security/               # CSRF, session, rate limit, multipart parsing, Redis client options, security events
│   ├── submission/             # submit the paid draft, double-submit latch
│   ├── dashboard/              # "Your applications": its paths, the keep-draft field, session save
│   ├── assets/                 # SCSS and JS bundles
│   └── pages/                  # routes: (journey)/ (payment)/ (errors)/ (components)/ applications/ __conformance/
├── config/                     # `config` layers: default, production, custom-environment-variables
├── libs/                       # workspaces, imported by name
├── e2e-tests/                  # Playwright, including the @smoke subset
├── test/conformance/           # the conformance harness (node:test) — DO NOT MOVE
├── .business_context/          # the captured spec of the live service — DO NOT MOVE
├── charts/deed-poll-web/       # the Helm chart
├── Dockerfile                  # the root image the pipeline builds
└── Jenkinsfile_CNP             # nodejs / deed-poll / web
```

Turborepo drives the per-package builds and tests. The app's own scripts are suffixed `:web`
(`build:web`, `test:web`, `lint:web`) and declared in `turbo.json` as `//#…` tasks, because turbo only
runs a root-package script under that spelling and a root `//#build` running `turbo build` would recurse.

## Routing

`simple-router` discovers routes from `src/pages/` — every `.ts` file is scanned recursively and its
exported `GET` / `POST` functions mounted:

- `src/pages/(journey)/journeytype.ts` → `/journeytype` — `(group)` segments are stripped from the URL but
  added as Nunjucks view paths, so co-located templates stay discoverable
- `src/pages/(payment)/payment-pending.ts` → `/payment-pending`
- `src/pages/[id].ts` → `/:id`

The groups are how the app is organised: `(journey)` the applicant's path, `(payment)` the hand-over and
return, `(errors)` the error and dead-end pages, `(components)` shared partials, and `__conformance/` a
development-only diagnostic route.

## Journey pages are data, not controllers

The load-bearing decision. A journey page is a definition in `libs/deed-poll-journey` — its fields, their
validation, the copy in `en` and `cy`, and where answering it leads — plus a thin file under `src/pages/`
that calls `createJourneyPage`. Adding a page means adding data, not writing a controller.

`.claude/rules/frontend.md` is the reference, and it is mandatory rather than advisory: a hand-written
controller for a journey page will pass review nowhere.

The engine owns:

- **Field definitions and server-side validation.** Validation is not a template concern — an `accept`
  attribute or a `required` marker is not a rule, and `yarn test:conformance:integrity` is the suite that
  asks whether a crafted request gets past one.
- **Branching.** Which page follows which answer, including the routes to
  `/cannot-use-this-service`.
- **Sections.** Every registered page except `/check-answers` belongs to one of six sections, shown above
  its heading as "Section N of 6: {name}". A new page must be given a `section`, and the section may never
  go down along a route; `page-registry.test.ts` holds both. Sections are counted rather than questions
  because the branches change how many questions a citizen answers, never which sections they pass through.
- **The summary.** `/check-answers` is derived from the same definitions, so a new field appears there
  without being added twice.
- **The citizenship derivation**, whose legal mapping is explicitly **not** validated by any test here —
  the harness asserts structure only. Do not encode legal rules before sign-off.

## The `deed-poll-api` boundary

`libs/deed-poll-api-client` is one package with three deliberately unequal exports. Paths in the table are
relative to that package — the repo root has its own `src/api/`, which is this app's API configuration:

| Part | Exported from the index? | Why |
|---|---|---|
| `openapi.yaml` | n/a | The contract, as the consumer sees it. `src/api/contract.test.ts` fails if it and the adapter drift |
| `src/api/client.ts` | **yes** — the only entry point | The adapter. Everything above it sees domain types |
| `wire.ts` | **no** | The snake_case wire shape. Nothing above the adapter may know the API's spelling |
| `src/mock/` | **no** | An in-memory implementation for local work and tests, on `:3200` |

Two properties of the adapter shape everything that consumes it:

- **It returns `ApiResult<T>`, a discriminated union, and never throws.** A rejected call, a timeout or an
  unreachable API is an ordinary journey state that a page renders as copy — not an exception, and not a
  500.
- **It is the only thing that knows the API exists.** A page never constructs a URL, a header or a wire
  payload.

`openapi.yaml` carries the api's citizen operations (`/citizen/applications`, create, list, read, save, delete; the list
with `include=submitted` returns submitted applications too, each with the status the api computed), each
sent with the S2S token and the citizen's own bearer. Authenticating this app **to** that API is outstanding and tracked in
[`external-dependencies.md`](external-dependencies.md) — a real credential, not an optional one.

## State: the draft, and a session that points at it

Answers live in the citizen's draft at `deed-poll-api` (`src/journey/draft-session.ts`): the first valid page creates it,
each later page merges into it with the revision it read, and a draft is kept for the period a Delivery Manager sets (30
days to start). Failures are shown as copy (`src/journey/draft-failure.ts`); only a 401 ends the session. Start again
deletes the open draft, except from "Your applications", which keeps it; either way a signed-in citizen moves to a new
session id carrying only the sign-in, so a delayed write cannot put the abandoned draft back (plan
[`plans/20261213-start-again-stale-session.md`](plans/completed/20261213-start-again-stale-session.md)). A draft the api
refuses to delete because it holds a payment (409 `HOLDS_PAYMENT`) is kept, and the citizen is shown why on
`/applications`. At sign-in a citizen who was starting lands on "Your applications" when they have any application, and
otherwise on the first question; a citizen heading for a specific page goes there with their newest draft open, except a
payment return (plan [`plans/20261214-citizen-3b-dashboard.md`](plans/completed/20261214-citizen-3b-dashboard.md), decision 4). The session is an Express session backed by Redis (the guarded store in `src/auth/`), signed with
`SESSION_SECRET`, ending after 24 idle minutes, 8 hours or the access token's expiry (see "Security posture" below). Consequences worth stating:

- **Redis is the only runtime dependency of a healthy pod**, and it is what the readiness probe checks. During an
  outage a session command fails at once or after a 5 s timeout rather than queueing (`src/security/redis-client.ts`),
  so the request reaches the 500 error page; it is never treated as signed in or signed out
  (`src/auth/session-store-outage.test.ts`).
- **The session is serialised on every request.** It holds the sign-in and the draft id, not the answers.
- **Nothing applicant-specific is cached anywhere else**, and nothing is written to disk.
- Payment is a redirect out and back, and the citizen pays **before** the application is submitted (plan
  [`plans/20261210-govuk-pay-cutover.md`](plans/completed/20261210-govuk-pay-cutover.md)). The flow is in "The payment
  flow" below.

## The payment flow

`deed-poll-api` holds the GOV.UK Pay key and the fee, and refuses to submit an unpaid draft. This app never sees
a fee, a key or a card.

1. **Check your answers** (`POST`) runs the completeness check, creates the draft if there is none, and starts a
   payment with `POST /citizen/applications/{id}/payment` under the citizen's bearer
   (`src/payment/pay-for-application.ts`). It does not submit. An `unstored-evidence` blocker (a held file on the
   route with no `documentId`) is shown on `GET` too, with the contact route in place of Submit, and no api call is
   made. Once the draft has dropped its off-route answers, off-route files are deleted at the api
   (`DELETE /citizen/applications/{id}/documents/{documentId}`, a 404 counting as deleted) and then dropped from the
   session (`onRouteUploads`), all before the payment starts, so an abandoned branch's evidence is never filed.
2. A `nextUrl` in the answer is checked by `approvePaymentRedirect` against `PAYMENT_REDIRECT_ORIGINS`
   (`src/payment/payment-origins.ts`) and answered with a `303` to it. An answer of `success` with no `nextUrl`
   means already paid and goes straight to the return route. `nextUrl` is never logged or stored.
3. **GOV.UK Pay** shows the amount and takes the card, then returns the citizen to `/payment-return/{draftId}`.
   The return URL is the api's configuration, not this app's, which is why `WEB_PUBLIC_URL` no longer builds it.
4. **The return route** (`src/pages/(payment)/payment-return/[draftId].ts`, logic in
   `src/payment/payment-return.ts`) reads `GET /citizen/applications/{id}/payment` and maps its state
   (`src/payment/payment-status.ts`): `success` submits, `failed`/`cancelled`/`error` go to `/payment-failed`,
   the in-progress states to `/payment-pending` (re-checked up to `MAX_PAYMENT_CHECKS`, and a 503 or other failed
   read counts as still checking), and `not_started` back to check your answers.
5. **Submit** (`POST /citizen/applications/{id}/submit`, `src/submission/submit-application.ts`), behind
   `src/submission/submit-once.ts`'s latch, stores
   the reference, regenerates the session and redirects to `/confirmation`. The api answers a replay with 200 and
   the same reference, so a refreshed return page never makes a second case. A 402 re-reads the payment; a
   `STALE_REVISION` is retried once; a 503 goes to `/payment-unavailable`; anything else unexpected goes to
   `/payment-problem`. Before the latch, `submitPaidApplication` refuses a session holding an unstored file
   (`hasUnstoredUpload`, route-blind because the return path never loads the answers) or holding no record of its
   files at all. Either goes to `/application-not-sent`, and the submit is never called (plan
   `docs/plans/completed/20261213-upload-evidence-gate.md`). A `success` return on a session with no record of its
   files (restored after signing in again) first reads the api's list of the draft's documents; a failed read goes
   to `/payment-unavailable` and submits nothing.

**The id in the return path is only a lookup key.** If the session holds a draft id, it wins over the path's. If
it holds none (the session expired and the citizen signed in again — `src/auth/session-lifetime.ts` sends an
expired `/payment-return/…` to sign in with that `returnTo`), only a 200 from the api's owner-scoped payment read
may put the path's id into the session; the api answers 404 for anyone else's draft. There is no payment
binding cookie, and answers are never rehydrated from anything but the draft read.

`/pay` is `POST`-only: the "Try again" button on `/payment-failed`, which starts a new payment on the same draft.
The api replaces only a payment that ended unpaid.

## Shared libraries

| Package | What it provides |
|---|---|
| `libs/deed-poll-journey` | The journey engine — the largest lib, and ours |
| `libs/deed-poll-api-client` | The contract, the one adapter, and the mock |
| `libs/cloud-native-platform` | Properties volume (Key Vault), App Insights, health checks |
| `libs/express-govuk-starter` | Nunjucks setup, Vite assets, Helmet/CSP, cookie manager, error pages, filters |
| `libs/express-session-redis` | The session store this app uses |
| `libs/express-session-postgres` | Template scaffolding for a store this service does **not** use |
| `libs/simple-router` | File-based routing |

The four `@hmcts-cft/*` packages are the template's and are published; fixes made to them here are queued
for upstreaming in [`upstream-fixes.md`](upstream-fixes.md). The two `deed-poll-*` packages are ours and
are private.

Secrets and health checks are wired in `src/app.ts`:

```typescript
const chartPath = path.join(__dirname, "../charts/deed-poll-web/values.yaml");

// Aliases come from the chart's keyVaults: block. This call fails *silently* if it cannot find or parse
// the chart — see DEPLOYMENT.md, and src/deployment-chart.test.ts, which is why the list is pinned.
// REDIS_URL is omitted so the local config/default.json value wins over whatever the vault holds.
await getPropertiesVolumeSecrets({ chartPath, omit: ["REDIS_URL"] });

app.use(healthcheck({ checks: { redis: hc.raw(() => redisConnection.ping()) } }));
```

## Security posture

- **Sign-in, and a session that ends at IDAM too.** Citizens sign in with IDAM (authorization code with PKCE,
  `src/auth/`); every journey and payment page is behind an allowlist gate (`src/auth/require-citizen.ts`).
  The session ends after 24 idle minutes, 8 hours or the token's expiry, decided from its own timestamps
  (`src/auth/session-lifetime.ts`), and ending it here ends it at IDAM (ADR-0012). The store is
  deed-poll-admin's guarded one, so a request in flight cannot write a session back after it ended. The one
  exception to ending at IDAM, a citizen returning late from GOV.UK Pay, applies only to the draft that was handed
  over: every change of the draft id goes through `setApplicationId`, which drops the hand-over marker. The
  deployed cookie is `__Host-connect.sid`. Drafts are owned by the IDAM `uid`, which the api takes from the
  bearer and this repo never sends. Application ids from the API must
  be unguessable — the contract says so — because `GET /citizen/applications/{id}` returns personal data.
- **CSRF**: a session-backed synchroniser token, `src/security/csrf.ts`.
- **CSP**: Helmet with nonces, and `form-action` naming the card page's origin — without which the browser
  silently refuses the hand-over from check your answers' `POST` (and `POST /pay`). AAT and preview set
  `PAYMENT_REDIRECT_ORIGINS` to `https://card.payments.service.gov.uk`; production sets nothing, so it refuses
  every hand-over. The strict policy applies in `dev:nowatch` too, so the
  e2e suite runs under it. Google's origins are allowed only when `gtm.enabled` is set *and* a container id is
  given (`src/analytics/google-tag-manager.ts`), which no deployed environment does today.
- **Rate limiting**: `src/security/rate-limit.ts`.
- **Uploads**: parsed by `src/security/parse-multipart.ts` with server-enforced limits. Each accepted file is sent to `deed-poll-api` (`POST /citizen/applications/{id}/documents`) as it is attached and its bytes are not kept; only the metadata and the api's `documentId` are held in the session. Removing a file deletes it at the api first, and opening a draft (continue, the sign-in resume, check your answers, `/pay`) rebuilds the held files from the api's list (plan `docs/plans/20261214-citizen-5b-web-evidence-uploads.md`). Until every held file carries a stored `documentId`, check your answers will not start a payment and the return route will not submit; no setting switches this off (plan `docs/plans/completed/20261213-upload-evidence-gate.md`).
- **Applicant data never leaves the API call and the draft it is saved in.** It is not logged, and
  `__conformance/` returns no `state.answers` and 404s under `NODE_ENV=production`.

## Deployment

One image, one chart, one `Jenkinsfile_CNP` component (`nodejs` / `deed-poll` / `web`), no Terraform in
this repo — the vault, App Insights and Redis are all created by `hmcts/deed-poll-infra`, which must apply
before this repo can deploy. Preview environments get an ephemeral Redis subchart.

The details, including the three-secret vault list and how a missing chart fails silently, are in
[`DEPLOYMENT.md`](DEPLOYMENT.md); the pipeline is in [`PIPELINES.md`](PIPELINES.md).

## Testing

| Type | Tool | Location |
|---|---|---|
| Unit / integration | Vitest | co-located `*.test.ts` |
| End-to-end | Playwright | `e2e-tests/` — runs in no pipeline stage yet, and `PIPELINES.md` says why |
| Smoke | Playwright, `@smoke` | `e2e-tests/tests/smoke.spec.ts` — the subset that can run after a deploy |
| Accessibility | Axe-core + Playwright | inside the e2e suite, on every page of the journey walk |
| Conformance | node:test + Playwright | `test/conformance/` — measures the rebuild against the captured spec |

`yarn test` runs Vitest, which transpiles without type-checking, so it passes on code `yarn build`
rejects. Run both. The Jenkins build stage is `yarn lint` and nothing else — the type check happens inside
the image build, because the `Dockerfile` runs `yarn build`.

Never average the conformance suites: a build can score 100% parity and 0% improvements, meaning it
faithfully cloned every known defect. [`conformance.md`](conformance.md) explains what each measures.

## Technology

| Layer | Choice |
|---|---|
| Runtime | Node.js 24 (`.nvmrc`; the container base image is still 22 — a known mismatch) |
| Framework | Express 5 |
| Language | TypeScript, strict, ES modules only |
| Templating | Nunjucks + GOV.UK Frontend |
| Session store | Redis |
| Persistence | **None here** — `deed-poll-api` |
| Build | Turborepo + Vite, `tsc` for the libs |
| Lint / format | Biome |
| Testing | Vitest, Playwright, node:test |
| Container | Docker, multi-stage, HMCTS Alpine base |
| Orchestration | Kubernetes + Helm on AKS, via Jenkins CNP |
