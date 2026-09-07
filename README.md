# deed-poll-web

The public-facing **"Change your name by deed poll"** service. Express 5 + Nunjucks + GOV.UK Design
System, on the [HMCTS Express monorepo template](https://github.com/hmcts/expressjs-monorepo-template).

## 🚀 Overview

This app rebuilds the live MoJ Forms deed-poll service against a reverse-engineered spec of it
(`.business_context/MoJ_forms/` — 25 pages, 43 fields, 11 routing edges), fixing the recorded defects
rather than reproducing them. Progress against the spec is measured by a conformance harness, not by
judgement — see [`docs/conformance.md`](docs/conformance.md).

**It holds no database.** Journey answers live in the session until submission; persistence, fee
resolution and payment state belong to `deed-poll-api`, which **does not exist yet**. The contract is
defined here in [`libs/deed-poll-api-client/openapi.yaml`](libs/deed-poll-api-client/openapi.yaml) and an
in-memory mock stands in for it locally and in tests.

| Where to look | For |
|---|---|
| [`docs/plans/01-walking-skeleton.md`](docs/plans/01-walking-skeleton.md) | The architecture decisions and what is built so far |
| [`docs/conformance.md`](docs/conformance.md) | How the rebuild is measured, and what is deliberately not measured |
| [`docs/external-dependencies.md`](docs/external-dependencies.md) | Environment variables, and everything blocked on someone outside the team |
| [`docs/upstream-fixes.md`](docs/upstream-fixes.md) | Fixes made to `@hmcts-cft/*` template libs, for upstreaming |
| [`.claude/rules/frontend.md`](.claude/rules/frontend.md) | How to add a journey page |

The applicant journey starts at <http://localhost:3000/journeytype>. `/` is still the template's feature
landing page.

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
- **Session Handling**: Session management using Redis or Postgres

### Simple Router  
A lightweight file-system router for Express applications, inspired by Next.js routing.

- **File-based Routing**: Maps files in directories to Express routes automatically
- **Dynamic Parameters**: Support for dynamic route segments using `[param]` syntax (e.g., `/users/[id]`)
- **HTTP Method Exports**: Export handlers for any HTTP method (GET, POST, PUT, DELETE, etc.)
- **Middleware Support**: Single handlers or arrays of middleware for complex request pipelines
- **Multiple Mount Points**: Mount different directories with different URL prefixes
- **Zero Dependencies**: Lightweight implementation with no external dependencies

### Monorepo Architecture
- Single repository for multiple applications (e.g. multiple frontends sharing common code, APIs or libraries)
- Workspace-based structure with Yarn workspaces
- Shared libraries for common functionality
- Testing with Vitest and Playwright
- Helm charts for Kubernetes deployment
- GitHub Actions CI/CD pipeline
- Biome for fast linting and formatting

## Project Structure

```
deed-poll-web/
├── apps/                       # Deployable applications
│   ├── api/                    # REST API server (Express 5.x) — template example
│   ├── crons/                  # Cron jobs
│   ├── postgres/               # Migration runner + Prisma Studio — template example
│   └── web/                    # The deed-poll service (Express 5.x + Nunjucks)
│       └── src/
│           ├── api/            # deed-poll-api configuration (base URL, timeout)
│           ├── journey/        # Express glue for journey pages — createJourneyPage, page copy
│           ├── payment/        # Fee, payment hand-over, status and destination
│           ├── security/       # CSRF, session, rate limit, multipart parsing
│           ├── submission/     # Create + submit the application, double-submit latch
│           └── pages/          # Routes (simple-router): (journey)/ (payment)/ (errors)/ (components)/
├── libs/                       # Modular packages (explicitly registered)
│   ├── deed-poll-journey/      # Journey engine: page definitions, validation, branching, summary
│   ├── deed-poll-api-client/   # openapi.yaml, the one adapter, and the in-memory mock
│   ├── cloud-native-platform/  # Cloud Native Platform features
│   ├── express-govuk-starter/  # GOV.UK Frontend integration
│   ├── postgres-prisma/        # Database client (Prisma) — template example, unused here
│   ├── simple-router/          # Simple Router features
│   └── [your-module]/          # Your feature modules
│       └── src/
│           ├── pages/          # Page routes (imported in web app)
│           ├── routes/         # API routes (imported in API app)
│           ├── locales/        # Translations (loaded by govuk-starter)
│           └── assets/         # Module assets (compiled by vite)
├── e2e-tests/                  # End-to-end tests (Playwright)
├── test/conformance/           # Conformance harness (node:test). DO NOT MOVE — it resolves
│                               # .business_context/MoJ_forms relative to the repo root
├── .business_context/          # The reverse-engineered spec of the live service. DO NOT MOVE
├── docs/                       # Documentation, plans and ADRs
├── helm/                       # Helm charts for Kubernetes deployment
└── package.json                # Root configuration
```

## 🏁 Getting Started

### Prerequisites

- Node.js 22+
- Yarn 4+
- Docker (optional, for PostgreSQL)

### Quick Setup

```bash
# Install dependencies
yarn install

# Run development server
yarn dev
```

### Services

| Service | URL | Description |
|---------|-----|-------------|
| Web Application | http://localhost:3000 | The deed-poll service. Journey starts at `/journeytype` |
| deed-poll-api mock | http://localhost:3200 | In-memory implementation of `libs/deed-poll-api-client/openapi.yaml`. Started by `yarn dev`, or on its own with `yarn mock:api` |
| Conformance fixtures | http://localhost:3100 | Serves the captured pages. Started with `yarn fixtures` |
| API Server | http://localhost:3001 | REST API backend — template example, not part of the deed-poll service |
| Prisma Studio | http://localhost:5555 | Database management UI — template example; this service has no database |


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

# Database Operations
yarn db:migrate                 # Apply migrations  
yarn db:migrate:dev             # Auto apply migrations, add new migrations if necessary
yarn db:generate                # Generate the Prisma client
yarn db:studio                  # Open Prisma Studio
yarn db:drop                    # Drop all tables and reset the database

```

### Releasing a library

Published libraries (currently `@hmcts-cft/simple-router`, `@hmcts-cft/cloud-native-platform`, `@hmcts-cft/express-govuk-starter`, `@hmcts-cft/express-session-postgres`, `@hmcts-cft/express-session-redis`) ship to the HMCTS Azure Artifacts `hmcts-lib` feed via [release-please](https://github.com/googleapis/release-please). Versioning and changelogs are derived from [Conventional Commits](https://www.conventionalcommits.org/).

To ship a change:

1. Make your code change in `libs/<package>/`.
2. Commit with a Conventional Commit message:
   - `fix(<package>): …` → patch bump
   - `feat(<package>): …` → minor bump
   - `feat(<package>)!: …` or a `BREAKING CHANGE:` footer → major bump
   - `chore:`, `docs:`, `refactor:`, `test:` etc → no release
3. Open and merge your PR as usual.

The Release workflow (`.github/workflows/workflow.release.yml`) opens (or updates) a single **release PR** that bumps the affected `package.json` versions and appends to each `CHANGELOG.md`. Merging that PR publishes to Azure Artifacts, pushes per-package git tags, and creates GitHub releases.

The release plumbing lives in [`hmcts/cnp-githubactions-library`](https://github.com/hmcts/cnp-githubactions-library) (`npm-publish-library`) — this repo just invokes the reusable workflow with `secrets: inherit`. Auth uses the org-level `AZURE_DEVOPS_ARTIFACT_USERNAME` / `AZURE_DEVOPS_ARTIFACT_TOKEN` pair (same pair Gradle publishes use).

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

To publish a library currently marked `private: true` (e.g. `onboarding`, `postgres-prisma`), drop the `"private": true` flag, rename it under the `@hmcts-cft` scope, add the same `publishConfig.registry` / `files` / `license` / `repository` fields to its `package.json` as `simple-router` has, register its path in `release-please-config.json` and seed its current version in `.release-please-manifest.json`.

### Creating a New Feature Module

Feature libs under `libs/` hold **pure domain logic** — services, queries, validation, navigation. Pages, route handlers, and assets live in the consuming apps (`apps/web/src/pages/`, `apps/api/src/routes/`, `apps/web/src/assets/`). Prisma schemas live in `libs/postgres-prisma/prisma/schema/`. There is no per-module registration metadata; apps import named functions directly.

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

4. **Add a path mapping in the root `tsconfig.json`** — used by IDE/tsserver and by `vitest` (via `vite-tsconfig-paths`) to resolve `@hmcts/my-feature` to `src/` before `dist/` exists:
```json
{
  "compilerOptions": {
    "paths": {
      "@hmcts/my-feature": ["libs/my-feature/src"]
    }
  }
}
```

5. **Write the domain code** under `src/my-feature/` — typically `service.ts`, `queries.ts`, `validation.ts`, with co-located `*.test.ts` files. Re-export from `src/index.ts`:
```typescript
export * from "./my-feature/service.js";
export * from "./my-feature/queries.js";
export * from "./my-feature/validation.js";
```

6. **Add the lib as a dependency** of each consuming app:
```jsonc
// apps/web/package.json (or apps/api/package.json)
"dependencies": {
  "@hmcts/my-feature": "workspace:*"
}
```
Then run `yarn install` from the repo root.

7. **Use it from the apps** with named imports:
```typescript
// apps/api/src/routes/my-feature/index.ts
import { createMyFeature } from "@hmcts/my-feature";

export const POST = async (req, res) => {
  const result = await createMyFeature(req.body);
  res.status(201).json(result);
};
```

That's it — no further wiring. `turbo run dev` picks the new lib up automatically and runs its `tsc --watch`; the apps' nodemon watches `../../libs/*/dist` so they restart whenever the lib emits.

#### If the feature needs database tables

Add a Prisma model file under `libs/postgres-prisma/prisma/schema/`:
```
libs/postgres-prisma/prisma/schema/my-feature.prisma
```
Prisma's multi-file schema picks it up automatically. While `yarn dev` is running, saving a `.prisma` file regenerates the Prisma client and triggers an app restart — no manual step needed for the client side. When you're ready to land the schema change, run `yarn db:migrate:dev` to create + apply the migration (this stays a deliberate step so you control the migration name).

#### If the feature needs pages or static assets

Pages, templates, and assets are **app-scoped**, not lib-scoped:
- **Web pages** — `apps/web/src/pages/my-feature/(group)/page.{ts,njk}`. `simple-router` discovers them; `(group)` segments don't appear in the URL.
- **API routes** — `apps/api/src/routes/my-feature/[id].ts` (dynamic) or `apps/api/src/routes/my-feature/index.ts`.
- **SCSS/JS bundles** — `apps/web/src/assets/css/my-feature.scss`, `apps/web/src/assets/js/my-feature.ts`. Vite picks them up from `apps/web/src/assets/`.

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

The GitHub Action pipelines contain a number of security checks, including:

- **Dependency Scanning**: Automatically scans for vulnerabilities in dependencies
- **SonarQube**: SAST analysis for code quality and security
- **Claude Security Scans**: Claude AI-powered security scans for code vulnerabilities

## License

MIT
