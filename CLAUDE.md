# deed-poll-web AI Development Guide

## What this service is

The public-facing **"Change your name by deed poll"** service, rebuilt on the HMCTS Express monorepo
template against a reverse-engineered spec of the live MoJ Forms service
(`.business_context/MoJ_forms/`). See [`docs/plans/01-walking-skeleton.md`](docs/plans/01-walking-skeleton.md)
for the decisions that shape it and [`docs/conformance.md`](docs/conformance.md) for how the rebuild is
measured.

**One deployable application.** The template's four-app layout is gone: the app lives at the repo root,
`libs/` stays a workspace, and there is one image, one Helm chart at `charts/deed-poll-web/` and one
`Jenkinsfile_CNP` component (`nodejs` / `deed-poll` / `web`). See
[`docs/plans/jenkins-pipeline-cutover.md`](docs/plans/jenkins-pipeline-cutover.md) for why, and
[`docs/PIPELINES.md`](docs/PIPELINES.md) for what each stage runs.

## Architecture decisions — implement these, do not revisit

1. **This service holds no database and no ORM.** A signed-in citizen's answers are saved in `deed-poll-api` as a
   draft, page by page (plan `docs/plans/completed/20261202-citizen-2c-save-and-return.md`); each request reads the open draft
   into the journey engine's state and each valid page is saved back. The session, in Redis, keeps only the sign-in and
   the id of the open draft. All persistence, fee resolution and payment state belong to `deed-poll-api`. There is no ORM
   schema, no database connection string and no database secret in the chart — do not add one, and do not add a
   persistence layer here. Uploaded files go to the api as each is attached (`POST /citizen/applications/{id}/documents`)
   and their bytes are not kept here; a file is held only with the `documentId` the api returns, removing it deletes it
   there, and opening a draft rebuilds the held files from the api's list (plan
   `docs/plans/20261214-citizen-5b-web-evidence-uploads.md`). Until every held file carries a stored `documentId`,
   check-answers will not start a payment and the return route will not submit (plan
   `docs/plans/completed/20261213-upload-evidence-gate.md`); there is no switch to turn that off.
2. **`deed-poll-api` serves the citizen draft operations** (`/citizen/applications`: create, list, read, save, delete; the list with `include=submitted` also
   returns submitted applications, each with an api-computed status, action, deletable and paid flag, and a `next_step` (null, or the usual length in days and whether it is taking longer than usual) that "Your
   applications" renders and never decides, and a delete may be refused 409 `HOLDS_PAYMENT`),
   each call carrying the S2S token and the citizen's own IDAM bearer. The contract is restated here in
   `libs/deed-poll-api-client/openapi.yaml` (the published spec omits some error responses) and consumed through **one** adapter,
   `libs/deed-poll-api-client/src/api/client.ts`. Nothing above the adapter may know the API exists:
   `wire.ts` (the snake_case wire shape) and `src/mock/` are deliberately not exported from the package
   index. The adapter returns `ApiResult<T>`, a discriminated union, and **never throws** on a failed
   call — a rejected or unreachable API is an ordinary journey state a page renders as copy.
3. **Citizens sign in with HMCTS IDAM** (ADR-0011 and ADR-0012 in deed-poll-documentation, replacing "the
   citizen is anonymous"; plan `docs/plans/20261201-citizen-sign-in.md`). Client `deed-poll-web`, the shared
   `citizen` role (logged if missing, never required), nothing from Access Management. Every journey and payment
   page needs a signed-in citizen (`src/auth/require-citizen.ts`, an allowlist: a page is gated unless it is
   listed); `/`, the eligibility check, the footer pages, cookies and the sign-in and sign-out pages are public.
   A session ends after 24 idle minutes, 8 hours, or when the access token expires, and ending it here ends it at
   IDAM too. There is no token refresh.
4. **`deed-poll-api` owns GOV.UK Pay, and the citizen pays before the application is submitted** (plan
   `docs/plans/completed/20261210-govuk-pay-cutover.md`). Check your answers starts a payment
   (`POST /citizen/applications/{id}/payment`) and redirects to the `nextUrl` it answers, after
   `approvePaymentRedirect` checks its origin against `PAYMENT_REDIRECT_ORIGINS`. GOV.UK Pay shows the amount and
   sends the citizen back to `/payment-return/{draftId}`, a return URL the api configures. That route reads the
   payment and, only when it is `success`, submits (`POST /citizen/applications/{id}/submit`) and shows the
   reference on `/confirmation`. Failed, pending, unavailable and problem outcomes have their own pages, and a `success` return whose session holds
   unstored evidence is not submitted and goes to `/application-not-sent`; every paid return reads the files from the
   api's list first and is not submitted if that read fails, and the api's own refusal of a draft missing required
   evidence also goes to `/application-not-sent`. The id
   in the return path is only a lookup key: the session's draft id wins, and without one only the api's
   owner-scoped read may set it. There is no fee page and no payment binding cookie. No GOV.UK Pay or Fees & Pay
   credentials, no fee code or amount anywhere in this repo. This
   says nothing about authenticating this app **to** `deed-poll-api`, which `openapi.yaml` requires and
   `docs/external-dependencies.md` tracks as outstanding — a different credential, and not optional.
5. **Journey pages are data plus copy**, not hand-written controllers — see
   [`.claude/rules/frontend.md`](.claude/rules/frontend.md), "Journey Pages".

## Core Development Commands

```bash
# Development
yarn dev                        # Start all services concurrently. Starts with `yarn dev:up`
                                # (`docker compose up -d`), so DO NOT run it in the shared devcontainer —
                                # it collides with the sister repo's Redis on 6379. Start the pieces by
                                # hand instead (docs/PIPELINES.md, "Running the same checks locally"):
                                #   yarn build:web:dev
                                #   yarn mock:api &
                                #   REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false tsx src/server.ts
                                # Sign-in needs deed-poll-admin's IDAM simulator (`deed-poll-idam`, :5556):
                                # `docker start deed-poll-idam`. `yarn test:e2e` seeds its citizen
                                # (citizen@example.com / Pa55word11) in `e2e-tests/global-setup.ts`

# Testing
yarn test                       # Run all tests across workspaces
yarn test:e2e                   # Playwright E2E tests
yarn test:coverage              # Generate coverage report

# Conformance — measures this rebuild against the captured spec. NOT part of `yarn test`, and most
# suites start red by design. Never quote a blended score; see docs/conformance.md
yarn test:conformance           # Full report (needs the app running)
yarn test:conformance:spec      # Spec parsers vs .business_context/MoJ_forms — must be 13/13, no app needed
yarn test:conformance:parity    # Does the rebuild match the captured pages?
yarn test:conformance:improvements  # Are the recorded defects fixed?
yarn test:conformance:integrity # Server-side rules a crafted request cannot get past
yarn test:conformance:a11y      # Axe over the captured page list
yarn fixtures                   # Serve the captured pages on :3100

# The deed-poll-api mock (also started by `yarn dev`)
yarn mock:api                   # In-memory implementation of libs/deed-poll-api-client/openapi.yaml, :3200

# Code Quality
yarn lint:fix                    # Run Biome linter
yarn format                     # Format code with Biome

# What the Jenkins stages run — see docs/PIPELINES.md
yarn lint                       # the build stage
yarn test                       # the test stage runs test, test:coverage and test:a11y, and fails on any
yarn test:smoke                 # the @smoke-tagged Playwright subset, run after every deploy
```

## Project Structure

The app is at the repo root; there is no `apps/` directory. `libs/` is still a Yarn workspace.

```
deed-poll-web/
├── src/                        # The deed-poll service (Express 5.x + Nunjucks)
│   ├── api/                    # deed-poll-api configuration (base URL, timeout)
│   ├── journey/                # Express glue for journey pages — createJourneyPage, page copy
│   ├── payment/                # Payment start, hand-over, return, status and destination
│   ├── auth/                       # IDAM sign-in, guarded session store, session lifetime, require-citizen
│   ├── analytics/              # whether GTM is on (enabled and a container id), which the CSP follows
│   ├── security/               # CSRF, session, rate limit, multipart parsing, Redis client options, security events
│   ├── submission/             # Submit the paid application, double-submit latch
│   ├── dashboard/              # "Your applications": its paths, the keep-draft field, session save
│   ├── assets/                 # SCSS and JS bundles, compiled by vite
│   └── pages/                  # Routes (simple-router). (journey)/ (payment)/ (errors)/ (components)/ applications/
├── config/                     # `config` package layers — default, production, env-var mapping
├── libs/                       # Modular packages (explicitly registered)
│   ├── deed-poll-journey/      # The journey engine: page definitions, validation, branching, summary
│   ├── deed-poll-api-client/   # openapi.yaml, the ONE adapter, and the in-memory mock
│   ├── cloud-native-platform/  # Cloud Native Platform features
│   ├── express-govuk-starter/  # GOV.UK Frontend integration
│   ├── express-session-redis/  # Redis session store — the one this app uses
│   ├── express-session-postgres/ # Template scaffolding for a store this service does not use
│   └── simple-router/          # Simple Router features
├── e2e-tests/                  # End-to-end tests (Playwright), including the @smoke subset
├── test/conformance/           # Conformance harness (node:test). DO NOT MOVE — it resolves
│                               # .business_context/MoJ_forms relative to the repo root
├── .business_context/          # The reverse-engineered spec of the live service. DO NOT MOVE
├── docs/                       # Documentation, plans and ADRs
├── charts/deed-poll-web/       # The one Helm chart. `charts` is literal — helmInstall requires it
├── Dockerfile                  # The root image `az acr build` builds. Runs `yarn build`
├── Jenkinsfile_CNP             # nodejs / deed-poll / web
└── package.json                # Root configuration, and the app's own scripts (`*:web`)
```

# Agent instructions

Claude must follow these instructions strictly when contributing code. Rules and conventions are mandatory and must be adhered to without exception. After implementing code, Claude must review it to ensure full compliance with these guidelines.

## Rules

- **TypeScript**: Strict mode enabled, no `any` types
- **Formatting**: Use Biome (`yarn format` before commits)
- **Linting**: Fix all Biome warnings (`yarn lint` or `yarn lint:fix`)
- **Biome runs at the repo root, and after every edit.** `yarn lint:fix` includes `biome check --write .`
  over the whole tree, and `.claude/settings.json` runs it as a `PostToolUse` hook. The negations in
  `biome.json`'s `files.includes` (`.business_context`, `docs`, `charts`, `test`, `e2e-tests`, `templates`,
  `smoke-output`, `.devcontainer`, `.github`) are load-bearing rather than tidiness: without them
  one edit reformats the 57 captured HTML pages every parity and a11y score is measured against. Do not
  widen that list. Note also that each lib's own `lint` is `biome lint src/` — formatting errors in `libs/`
  surface only at the root
- **Module System**: Use ES modules exclusively - `"type": "module"` is set in package.json
- **Hooks**: If hooks report failures, Claude must investigate and resolve them immediately
- **No CommonJS**: Use `import`/`export`, never `require()`/`module.exports`
- **Pinned dependencies**: Specific versions only (`"express": "5.1.0"`) - except peer dependencies
- **Tests**: Write tests for all new features and bug fixes. Aim for >90% code coverage
- **Colocate tests** with the code they test (e.g. `libs/deed-poll-journey/src/journey/uploads.test.ts` next to `libs/deed-poll-journey/src/journey/uploads.ts`)
- **Encapsulation**: Do not expose internal functions in order to test them

## Conventions

**Module Ordering**:
- consts outside the scope of a function should be at the top (e.g. `const COOKIE_NAME = "cookie_name";`)
- Exported functions should next
- Other functions should be ordered in the order they are used
- Interfaces and types should be at the bottom

**Domain driven folder structure**:
- Group by feature (e.g. `merge-request/`, `data-sources/`)
- Do not group by type (e.g. `models/`, `controllers/`, `services/`)
- Do not create generic folders (e.g. `utils/`, `helpers/`)

**Keep types with the code that uses them**:
- Do not create a types.ts file
- Types should be in the same file as the code that uses them

**Comments**:
- Use comments to explain why code exists, not what it does
- Keep comments minimal and reference documentation or specifications when possible

**Tests**:
- Use descriptive test names that explain the behavior being tested
- Follow Arrange-Act-Assert pattern in tests for clarity
- Write Playwright tests for user journeys in the `e2e-tests/tests/` folder

### Naming Conventions

Follow these strict naming conventions throughout the project:

### 1. The `deed-poll-api` wire format
- **Wire fields follow `libs/deed-poll-api-client/openapi.yaml`, operation by operation**, and the client
  renames nothing. The draft operations (`/citizen/applications`, `/citizen/applications/{id}`) and the document
  operations (`/citizen/applications/{id}/documents`, `/citizen/applications/{id}/documents/{documentId}`) are
  snake_case: `created_at`, `updated_at`, `mime_type`, `size_bytes`. The payment and submit
  operations (`/citizen/applications/{id}/payment`, `/citizen/applications/{id}/submit`) are camelCase, because
  that is what the api publishes: `nextUrl`, `amountPence`, `state`, `reference`
- The wire shape stays behind the adapter. `wire.ts` is deliberately not exported from the package
  index, so nothing above `libs/deed-poll-api-client/src/api/client.ts` sees it — everything else uses the
  camelCase domain types

### 2. TypeScript Variables
- Use camelCase: `userId`, `caseDetails`, `documentId`
- Booleans with `is/has/can`: `isActive`, `hasAccess`, `canEdit`

### 3. Classes and Interfaces
- Use PascalCase: `UserService`, `CaseRepository`
- NO `I` prefix: `UserRepository` not `IUserRepository`

### 4. Constants
- Use SCREAMING_SNAKE_CASE: `MAX_FILE_SIZE`, `DEFAULT_TIMEOUT`

### 5. Files and Directories
- Use kebab-case: `user-service.ts`, `case-management/`

### 6. API Endpoints
- Plural for collections: `/api/cases`, `/api/users`
- Singular for specific: `/api/case/:id`
- Singular for creation: `POST /api/case`

### 7. Package Names
- Use @hmcts scope: `@hmcts/auth`, `@hmcts/case-management`

### 8. Module Ordering
- consts outside the scope of a function should be at the top (e.g. `const COOKIE_NAME = "cookie_name";`)
- Exported functions should next
- Other functions should be ordered in the order they are used
- Interfaces and types should be at the bottom

## Principles

* **YAGNI**: You Aren't Gonna Need It - Don't add speculative functionality or features. Always take the simplest approach. 
* **Functional style** favour a simple functional approach. Don't use a class unless you have shared state
* **KISS**: Keep It Simple, Stupid - Avoid unnecessary complexity. Write code that is easy to understand and maintain.
* **Immutable**: Data should be immutable by default. Use const and avoid mutations to ensure predictable state.
* **Side Effects**: Functions should have no side effects. Avoid modifying external state or relying on mutable data.

## Performance Considerations

- Keep the session small. It holds the sign-in and the open draft's id; the answers are read from the api draft on each
  request and never stored here
- Every `deed-poll-api` call is on the request path. Give it a timeout, and render the timeout as copy —
  the adapter returns `ApiResult<T>` and never throws
- Consider caching for expensive computations, but not for anything applicant-specific
- Vite builds the asset bundles; check `dist/` rather than guessing when a page looks unstyled

## Security Best Practices

- Validate all user inputs **server-side**. An `accept` attribute or a `required` marker is not a rule —
  `yarn test:conformance:integrity` is the suite that asks whether a crafted request gets past
- Never log applicant personal data, and never surface it on a diagnostic route outside development
- Applicant data belongs in the `deed-poll-api` draft, nowhere else in this repo (the session holds only the draft id)
- Follow OWASP guidelines for web security

## Debugging Tips

1. **Module Loading**: Check imports in `src/app.ts`
2. **Secrets arriving under the wrong names**: `getPropertiesVolumeSecrets` swallows a chart it cannot
   find and returns an empty alias map, so this fails silently. `src/deployment-chart.test.ts` pins it
3. **Run commands from the root directory**: Run yarn test etc from the root directory

## Communication Style

Be direct and straightforward. No cheerleading phrases like "that's absolutely right" or "great question." Tell the user when ideas are flawed, incomplete, or poorly thought through. Focus on practical problems and realistic solutions rather than being overly positive or encouraging.

Challenge assumptions, point out potential issues, and ask questions about implementation, scalability, and real-world viability. If something won't work, say so directly and explain why it has problems rather than just dismissing it.