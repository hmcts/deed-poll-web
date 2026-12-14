# deed-poll-web

The public-facing **"Change your name by deed poll"** service. Express 5 + Nunjucks + GOV.UK Design
System, on the [HMCTS Express monorepo template](https://github.com/hmcts/expressjs-monorepo-template).

## 🚀 Overview

This app rebuilds the live MoJ Forms deed-poll service against a reverse-engineered spec of it
(`.business_context/MoJ_forms/` — 25 pages, 43 fields, 11 routing edges), fixing the recorded defects
rather than reproducing them. Progress against the spec is measured by a conformance harness, not by
judgement — see [`docs/conformance.md`](docs/conformance.md).

**It holds no database.** A signed-in citizen's answers are saved page by page in a `deed-poll-api` draft; the
session holds only the sign-in and the open draft's id. Persistence, fee resolution and payment state belong to
`deed-poll-api`, which takes the payment through GOV.UK Pay before this app submits the application, whose citizen operations are restated here in [`libs/deed-poll-api-client/openapi.yaml`](libs/deed-poll-api-client/openapi.yaml) and an
in-memory mock stands in for it locally and in tests. Uploaded evidence is sent to the api as each file is attached,
and an application pays and is submitted only once every file it holds is stored there
([`docs/plans/20261214-citizen-5b-web-evidence-uploads.md`](docs/plans/20261214-citizen-5b-web-evidence-uploads.md),
[`docs/plans/completed/20261213-upload-evidence-gate.md`](docs/plans/completed/20261213-upload-evidence-gate.md)).

| Where to look | For |
|---|---|
| [`docs/plans/01-walking-skeleton.md`](docs/plans/01-walking-skeleton.md) | The architecture decisions and what is built so far |
| [`docs/conformance.md`](docs/conformance.md) | How the rebuild is measured, and what is deliberately not measured |
| [`docs/external-dependencies.md`](docs/external-dependencies.md) | Environment variables, and everything blocked on someone outside the team |
| [`docs/upstream-fixes.md`](docs/upstream-fixes.md) | Fixes made to `@hmcts-cft/*` template libs, for upstreaming |
| [`docs/PIPELINES.md`](docs/PIPELINES.md) | The Jenkins CNP pipeline, what each stage runs, and the gaps before a green deploy |
| [`docs/DEPLOYMENT.md`](docs/DEPLOYMENT.md) | The chart, the vault, the three secrets, and how to debug a deployed pod |
| [`.claude/rules/frontend.md`](.claude/rules/frontend.md) | How to add a journey page |

The applicant journey starts at <http://localhost:3000/journeytype>. A signed-out visitor at `/` goes to the
eligibility check and then to sign-in. A signed-in citizen, or one who has just signed in with an application
(a draft or a submitted one), goes to "Your applications" at `/applications`. That page continues a draft,
deletes one that holds no payment and starts a new application (plan
[`docs/plans/completed/20261214-citizen-3b-dashboard.md`](docs/plans/completed/20261214-citizen-3b-dashboard.md)). It needs
deed-poll-api's phase 3a deployed first, see [`docs/external-dependencies.md`](docs/external-dependencies.md).
A submitted application's card also says how long the step it waits on usually takes, or that it is taking
longer than usual, when deed-poll-api (phase 4a) sends a figure; without one the card shows no line (plan
[`docs/plans/20261214-citizen-4b-next-step-timing.md`](docs/plans/20261214-citizen-4b-next-step-timing.md)).

## ✨ Key Features

### Cloud Native Platform
- **Health Checks**: Configurable health endpoints with readiness and liveness probes for Kubernetes deployments
- **Properties Volume**: Secure configuration management through mounted volumes with automatic environment variable injection
- **Azure Integration**: Built-in support for Azure Key Vault secrets management and properties volume mounting
- **Application Insights**: Comprehensive monitoring with Azure Application Insights including custom metrics and distributed tracing

### Express GOV.UK Starter for frontends
- **GOV.UK Design System**: Fully integrated GOV.UK Frontend with Nunjucks templates and automatic asset compilation
- **Internationalization**: Welsh language support with locale middleware and translation management system
- **Security Headers**: Pre-configured Helmet.js with CSP, HSTS, and nonce-based script protection
- **Asset Pipeline**: Vite-powered asset compilation with SCSS support and production optimization
- **Cookie Management**: Built-in support for cookie consent
- **Session Handling**: Session management using Redis (this service has no database)

### Simple Router  
A lightweight file-system router for Express applications, inspired by Next.js routing.

- **File-based Routing**: Maps files in directories to Express routes automatically
- **Dynamic Parameters**: Support for dynamic route segments using `[param]` syntax (e.g., `/users/[id]`)
- **HTTP Method Exports**: Export handlers for any HTTP method (GET, POST, PUT, DELETE, etc.)
- **Middleware Support**: Single handlers or arrays of middleware for complex request pipelines
- **Multiple Mount Points**: Mount different directories with different URL prefixes
- **Zero Dependencies**: Lightweight implementation with no external dependencies

### One app, plus libraries
- **One deployable application**: one image, one Helm chart, one `Jenkinsfile_CNP` component
  (`nodejs` / `deed-poll` / `web`). The app is at the repo root
- `libs/` is still a Yarn workspace — the journey engine and the API client earn the boundary
- Turborepo orchestrates the per-package builds and tests
- Testing with Vitest and Playwright, plus a conformance harness under `test/`
- Helm chart at `charts/deed-poll-web/` for Kubernetes deployment
- Jenkins CNP for CI/CD — see [`docs/PIPELINES.md`](docs/PIPELINES.md)
- Biome for fast linting and formatting

The template arrived with four apps (`web`, `api`, `crons`, `postgres`). Three of them were demo content
that deployed to AKS for no reason, and they were deleted in
[`docs/plans/jenkins-pipeline-cutover.md`](docs/plans/jenkins-pipeline-cutover.md) along with the
onboarding example, Prisma and this repo's Terraform.

## Project Structure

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
│   └── pages/                  # Routes (simple-router): (journey)/ (payment)/ (errors)/ (components)/ applications/
├── config/                     # `config` package layers — default, production, env-var mapping
├── libs/                       # Modular packages (explicitly registered)
│   ├── deed-poll-journey/      # Journey engine: page definitions, validation, branching, summary
│   ├── deed-poll-api-client/   # openapi.yaml, the one adapter, and the in-memory mock
│   ├── cloud-native-platform/  # Cloud Native Platform features
│   ├── express-govuk-starter/  # GOV.UK Frontend integration
│   ├── express-session-redis/  # Redis session store
│   ├── simple-router/          # Simple Router features
│   └── [your-module]/          # Your feature modules
│       └── src/
│           ├── [domain]/       # Domain logic, imported by name from src/
│           └── locales/        # Translations (loaded by govuk-starter)
├── e2e-tests/                  # End-to-end tests (Playwright), including the @smoke subset
├── test/conformance/           # Conformance harness (node:test). DO NOT MOVE — it resolves
│                               # .business_context/MoJ_forms relative to the repo root
├── .business_context/          # The reverse-engineered spec of the live service. DO NOT MOVE
├── docs/                       # Documentation, plans and ADRs
├── charts/deed-poll-web/       # The Helm chart. `charts` is literal — `helmInstall` requires that name
├── Dockerfile                  # The root image the pipeline builds. Runs `yarn build`
├── Jenkinsfile_CNP             # nodejs / deed-poll / web
└── package.json                # Root configuration, and the app's own scripts (`*:web`)
```

## 🏁 Getting Started

### Prerequisites

- Node.js 24 (see `.nvmrc`)
- Yarn 4+
- Redis on `localhost:6379` — the session store, and the only runtime dependency

### Quick Setup

```bash
# Install dependencies
yarn install

# Run development server
yarn dev
```

`yarn dev` starts with `yarn dev:up` (`docker compose up -d`) to bring up Redis. **In the shared
devcontainer, do not run it** — it collides with the sister repo's Redis on 6379. Start the pieces by
hand instead, as [`docs/PIPELINES.md`](docs/PIPELINES.md) describes.

### Services

| Service | URL | Description |
|---------|-----|-------------|
| Web Application | http://localhost:3000 | The deed-poll service. `/` goes to the eligibility check, then sign-in, then `/journeytype`, or `/applications` for a citizen with an application |
| IDAM simulator | http://localhost:5556 | Citizen sign-in. Not started here: it is deed-poll-admin's `deed-poll-idam` container (`rse-idam-simulator:local`), so one simulator serves both apps in the shared devcontainer. `docker start deed-poll-idam`, then sign in as `citizen@example.com` / `Pa55word11`, which `yarn test:e2e` seeds (`e2e-tests/global-setup.ts`). The simulator has no end-session handler, so signing out locally ends on its 404 after the session has already ended here |
| deed-poll-api mock | http://localhost:3200 | In-memory implementation of `libs/deed-poll-api-client/openapi.yaml`. Started by `yarn dev`, or on its own with `yarn mock:api` |
| Conformance fixtures | http://localhost:3100 | Serves the captured pages. Started with `yarn fixtures` |


## 📦 Development

### Available Commands

```bash
# Development
yarn dev                        # Start all services concurrently

# Testing
yarn test                       # Run all tests across workspaces
yarn test:e2e                   # Playwright E2E tests
yarn test:coverage              # Generate coverage report

# Conformance — measures this rebuild against the captured spec. NOT part of `yarn test`, and most
# suites start red by design: a build can score 100% parity and 0% improvements, meaning it faithfully
# cloned the defects. Never quote a blended score. See docs/conformance.md
yarn test:conformance           # Full report (needs the app running)
yarn test:conformance:spec      # Spec parsers vs .business_context/MoJ_forms — 13/13, no app needed
yarn test:conformance:parity    # Does the rebuild match the captured pages?
yarn test:conformance:improvements  # Are the recorded defects fixed?
yarn test:conformance:integrity # Server-side rules a crafted request cannot get past
yarn test:conformance:a11y      # Axe over the captured page list
yarn fixtures                   # Serve the captured pages on :3100

# The deed-poll-api mock (also started by `yarn dev`)
yarn mock:api                   # Port 3200. DEED_POLL_API_MOCK_SCENARIO picks a fixture set

# Code Quality
yarn lint:fix                    # Run Biome linter
yarn format                     # Format code with Biome

# What the Jenkins stages run — see docs/PIPELINES.md
yarn lint                       # the build stage
yarn test                       # the test stage runs test, test:coverage and test:a11y, failing on any
yarn test:smoke                 # the @smoke-tagged Playwright subset, run after every deploy
```

There are no database commands. This service has no database — see the Architecture decisions in
[`CLAUDE.md`](CLAUDE.md).

The root `package.json` carries both the aggregate scripts (`build`, `test`, `lint`, `format`, each a
`turbo` invocation) and the app's own (`build:web`, `test:web`, `lint:web`, `dev:web`, …). The app's could
not keep the plain names: turbo only runs a root-package script declared as `//#<script>` in
`turbo.json`, so a root `//#build` running `turbo build` would recurse.


### Releasing a library

> **Not currently wired.** The release workflow was `.github/workflows/workflow.release.yml`, deleted with
> the rest of the GitHub Actions pipeline in the Jenkins cutover. `release-please-config.json` and
> `.release-please-manifest.json` are still at the root, but nothing reads them — release automation is a
> separate decision from the cutover and has not been taken. The rest of this section describes how it
> worked, and is what a Jenkins-side or restored equivalent would have to reproduce.

Published libraries (currently `@hmcts-cft/simple-router`, `@hmcts-cft/cloud-native-platform`, `@hmcts-cft/express-govuk-starter`, `@hmcts-cft/express-session-postgres`, `@hmcts-cft/express-session-redis`) ship to the HMCTS Azure Artifacts `hmcts-lib` feed via [release-please](https://github.com/googleapis/release-please). Versioning and changelogs are derived from [Conventional Commits](https://www.conventionalcommits.org/).

To ship a change:

1. Make your code change in `libs/<package>/`.
2. Commit with a Conventional Commit message:
   - `fix(<package>): …` → patch bump
   - `feat(<package>): …` → minor bump
   - `feat(<package>)!: …` or a `BREAKING CHANGE:` footer → major bump
   - `chore:`, `docs:`, `refactor:`, `test:` etc → no release
3. Open and merge your PR as usual.

The Release workflow opened (or updated) a single **release PR** that bumped the affected `package.json` versions and appended to each `CHANGELOG.md`. Merging that PR published to Azure Artifacts, pushed per-package git tags, and created GitHub releases.

The release plumbing lives in [`hmcts/cnp-githubactions-library`](https://github.com/hmcts/cnp-githubactions-library) (`npm-publish-library`) — this repo invoked the reusable workflow with `secrets: inherit`. Auth used the org-level `AZURE_DEVOPS_ARTIFACT_USERNAME` / `AZURE_DEVOPS_ARTIFACT_TOKEN` pair (same pair Gradle publishes use).

Per-package configuration lives in [`release-please-config.json`](release-please-config.json); current versions are tracked in [`.release-please-manifest.json`](.release-please-manifest.json) — release-please updates the manifest each release.

#### Installing the published library in another repo

Add the following to your `.yarnrc.yml` so Yarn routes the `@hmcts-cft` scope to the Azure Artifacts feed and authenticates with a fresh Azure AD access token from your local `az` CLI session:

```yaml
npmScopes:
  hmcts-cft:
    npmRegistryServer: "https://pkgs.dev.azure.com/hmcts/Artifacts/_packaging/hmcts-lib/npm/registry/"
    npmAlwaysAuth: true
    npmAuthToken: "exec:az account get-access-token --resource 499b84ac-1321-427f-aa17-267ca6975798 --query accessToken -o tsv"
```

Then run `az login` once before `yarn install`. The `exec:` form re-runs `az` per request so the token is always fresh, no `.npmrc` and no long-lived PAT to manage. The GUID `499b84ac-1321-427f-aa17-267ca6975798` is the Azure DevOps resource ID.

To publish a library currently marked `private: true` (the two deed-poll libs, `deed-poll-journey` and `deed-poll-api-client`, are private and should stay that way while the contract lives here), drop the `"private": true` flag, rename it under the `@hmcts-cft` scope, add the same `publishConfig.registry` / `files` / `license` / `repository` fields to its `package.json` as `simple-router` has, register its path in `release-please-config.json` and seed its current version in `.release-please-manifest.json`.

### Creating a New Feature Module

Feature libs under `libs/` hold **pure domain logic** — services, validation, navigation. Pages, route handlers, and assets live in the app at the repo root (`src/pages/`, `src/assets/`). There is no per-module registration metadata; the app imports named functions directly.

For a journey page specifically, do **not** start here — journey pages are data plus copy, added to `libs/deed-poll-journey`, not hand-written controllers. See [`.claude/rules/frontend.md`](.claude/rules/frontend.md).

1. **Create the lib**:
```bash
mkdir -p libs/my-feature/src/my-feature
cd libs/my-feature
```

2. **`package.json`**:
```json
{
  "name": "@hmcts/my-feature",
  "version": "1.0.0",
  "type": "module",
  "exports": {
    ".": {
      "types": "./dist/index.d.ts",
      "default": "./dist/index.js"
    }
  },
  "scripts": {
    "build": "tsc",
    "dev": "tsc --watch",
    "test": "vitest run",
    "test:watch": "vitest watch",
    "format": "biome format --write .",
    "lint": "biome check .",
    "lint:fix": "biome check --write ."
  },
  "peerDependencies": {
    "express": "^5.1.0"
  }
}
```

3. **`tsconfig.json`**:
```json
{
  "extends": "../../tsconfig.json",
  "compilerOptions": {
    "outDir": "./dist",
    "rootDir": "./src",
    "declaration": true,
    "declarationMap": true
  },
  "include": ["src/**/*"],
  "exclude": ["**/*.test.ts", "dist", "node_modules"]
}
```

4. **Add a path mapping in the root `tsconfig.json`** — used by `tsc` and tsserver to resolve `@hmcts/my-feature` to `src/` before `dist/` exists. Note `vitest` deliberately does **not** use these mappings (there is no `vite-tsconfig-paths` plugin): the runner resolves through the workspace symlinks, because rewriting a bare specifier inside the module under test stops it matching a `vi.mock()` registered against that same specifier:
```json
{
  "compilerOptions": {
    "paths": {
      "@hmcts/my-feature": ["libs/my-feature/src"]
    }
  }
}
```

5. **Write the domain code** under `src/my-feature/` — typically `service.ts`, `validation.ts`, `navigation.ts`, with co-located `*.test.ts` files. Re-export from `src/index.ts`:
```typescript
export * from "./my-feature/service.js";
export * from "./my-feature/validation.js";
```

6. **Add the lib as a dependency** of the app:
```jsonc
// package.json (the root one — the app lives there)
"dependencies": {
  "@hmcts/my-feature": "workspace:*"
}
```
Then run `yarn install` from the repo root.

7. **Use it from the app** with named imports:
```typescript
// src/pages/my-feature/index.ts
import { createMyFeature } from "@hmcts/my-feature";

export const POST = async (req, res) => {
  const result = await createMyFeature(req.body);
  res.redirect("/my-feature/confirmation");
};
```

That's it — no further wiring. `turbo watch dev dev:web` picks the new lib up automatically and runs its `tsc --watch`.

#### If the feature needs to persist anything

It goes to `deed-poll-api`, through the single adapter in `libs/deed-poll-api-client` — add the operation to `openapi.yaml` first, then to the adapter and the in-memory mock. **This repo has no database**, and adding one would contradict the architecture decisions in [`CLAUDE.md`](CLAUDE.md). Journey answers belong in the api draft (`src/journey/draft-session.ts`); the session holds only the sign-in and the draft id.

#### If the feature needs pages or static assets

Pages, templates, and assets are **app-scoped**, not lib-scoped:
- **Pages** — `src/pages/my-feature/(group)/page.{ts,njk}`. `simple-router` discovers them; `(group)` segments don't appear in the URL.
- **SCSS/JS bundles** — `src/assets/css/my-feature.scss`, `src/assets/js/my-feature.ts`, registered as entries in `src/app.ts`. Vite picks them up from `src/assets/`.

Each handler imports its lib's domain functions directly (`import { … } from "@hmcts/my-feature"`).

## 🧪 Testing Strategy

| Type | Tool | Location | Purpose |
|------|------|----------|---------|
| **Unit Tests** | Vitest | Co-located `*.test.ts` | Business logic validation |
| **E2E Tests** | Playwright | `e2e-tests/` | User journey validation |
| **Accessibility Tests** | Axe-core + Playwright | `e2e-tests/` | WCAG 2.2 AA compliance, `target-size` included |
| **Conformance** | node:test + Playwright | `test/conformance/` | Measures the rebuild against `.business_context/MoJ_forms/`. Not part of `yarn test`; most suites start red by design — never quote a blended score. See [`docs/conformance.md`](docs/conformance.md) |

```bash
# Run specific test suites
yarn test                   # Unit tests
yarn test:e2e               # E2E tests
yarn test:coverage          # Coverage report
```

## Security

The Jenkins CNP pipeline runs a security stage (`yarn-audit-with-suppressions.sh`, written into the
workspace by the library) and a Sonar stage configured by `sonar-project.properties`. See
[`docs/PIPELINES.md`](docs/PIPELINES.md) for what each stage runs and which gaps remain — Sonar in
particular does not yet get a coverage report it can read.

Nothing calls `.github/scripts/setup-sonarcloud-project.sh` now that `.github/workflows/` is gone, since its
caller was one of those workflows. The Claude AI security scan went with them too.

In the application itself, the checks that matter most are server-side. `yarn test:conformance:integrity`
is the suite that asks whether a crafted request can get past a required field, an upload limit or a
missing citizenship section — an `accept` attribute is not a rule.

## License

MIT
