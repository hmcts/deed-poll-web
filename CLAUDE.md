# HMCTS Monorepo AI Development Guide

## What this service is

The public-facing **"Change your name by deed poll"** service, rebuilt on the HMCTS Express monorepo
template against a reverse-engineered spec of the live MoJ Forms service
(`.business_context/MoJ_forms/`). See [`docs/plans/01-walking-skeleton.md`](docs/plans/01-walking-skeleton.md)
for the decisions that shape it and [`docs/conformance.md`](docs/conformance.md) for how the rebuild is
measured.

## Architecture decisions — implement these, do not revisit

1. **This service holds no database and no Prisma schema.** Journey answers live in the session
   (`libs/deed-poll-journey`) until submission. All persistence, fee resolution and payment state belong
   to `deed-poll-api`. The **Database Operations** commands and the Prisma sections further down this
   file apply only to the template's leftover `onboarding` example and the `apps/postgres` runner; do not
   add Prisma models for deed-poll data.
2. **`deed-poll-api` does not exist yet.** The contract is defined here in
   `libs/deed-poll-api-client/openapi.yaml` and consumed through **one** adapter,
   `libs/deed-poll-api-client/src/api/client.ts`. Nothing above the adapter may know the API exists:
   `wire.ts` (the snake_case wire shape) and `src/mock/` are deliberately not exported from the package
   index. The adapter returns `ApiResult<T>`, a discriminated union, and **never throws** on a failed
   call — a rejected or unreachable API is an ordinary journey state a page renders as copy.
3. **The citizen is anonymous.** No login.
4. **`deed-poll-api` owns Fees & Pay.** This app redirects to `next_url` and asks the API for status on
   return. No Fees & Pay or GOV.UK Pay credentials, no fee code or amount anywhere in this repo. This
   says nothing about authenticating this app **to** `deed-poll-api`, which `openapi.yaml` requires and
   `docs/external-dependencies.md` tracks as outstanding — a different credential, and not optional.
5. **Journey pages are data plus copy**, not hand-written controllers — see
   [`.claude/rules/frontend.md`](.claude/rules/frontend.md), "Journey Pages".

## Core Development Commands

```bash
# Development
yarn dev                        # Start all services concurrently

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

# Database Operations
yarn db:migrate                 # Apply migrations  
yarn db:migrate:dev             # Auto apply migrations, add new migrations if necessary
yarn db:generate                # Generate the Prisma client
yarn db:studio                  # Open Prisma Studio
yarn db:drop                    # Drop all tables and reset the database
```

## Project Structure

```
deed-poll-web/
├── apps/                       # Deployable applications
│   ├── api/                    # REST API server (Express 5.x) — template example, not deed-poll
│   ├── crons/                  # Cron jobs
│   ├── postgres/               # Migration runner + Prisma Studio — template example
│   └── web/                    # The deed-poll service (Express 5.x + Nunjucks)
│       └── src/
│           ├── api/            # deed-poll-api configuration (base URL, timeout)
│           ├── journey/        # Express glue for journey pages — createJourneyPage, page copy
│           ├── payment/        # Fee, payment hand-over, status and destination
│           ├── security/       # CSRF, session, rate limit, multipart parsing
│           ├── submission/     # Create + submit the application, double-submit latch
│           └── pages/          # Routes (simple-router). (journey)/ (payment)/ (errors)/ (components)/
├── libs/                       # Modular packages (explicitly registered)
│   ├── deed-poll-journey/      # The journey engine: page definitions, validation, branching, summary
│   ├── deed-poll-api-client/   # openapi.yaml, the ONE adapter, and the in-memory mock
│   ├── cloud-native-platform/  # Cloud Native Platform features
│   ├── express-govuk-starter/  # GOV.UK Frontend integration
│   ├── postgres-prisma/        # Database client (Prisma) — template example, unused by deed-poll
│   └── simple-router/          # Simple Router features
├── e2e-tests/                  # End-to-end tests (Playwright)
├── test/conformance/           # Conformance harness (node:test). DO NOT MOVE — it resolves
│                               # .business_context/MoJ_forms relative to the repo root
├── .business_context/          # The reverse-engineered spec of the live service. DO NOT MOVE
├── docs/                       # Documentation, plans and ADRs
├── helm/                       # Helm charts for Kubernetes deployment
└── package.json                # Root configuration
```

# Agent instructions

Claude must follow these instructions strictly when contributing code. Rules and conventions are mandatory and must be adhered to without exception. After implementing code, Claude must review it to ensure full compliance with these guidelines.

## Rules

- **TypeScript**: Strict mode enabled, no `any` types
- **Formatting**: Use Biome (`yarn format` before commits)
- **Linting**: Fix all Biome warnings (`yarn lint` or `yarn lint:fix`)
- **Module System**: Use ES modules exclusively - `"type": "module"` is set in package.json
- **Hooks**: If hooks report failures, Claude must investigate and resolve them immediately
- **No CommonJS**: Use `import`/`export`, never `require()`/`module.exports`
- **Pinned dependencies**: Specific versions only (`"express": "5.1.0"`) - except peer dependencies
- **Tests**: Write tests for all new features and bug fixes. Aim for >90% code coverage
- **Colocate tests** with the code they test (e.g. `libs/onboarding/src/routes/index.test.ts` next to `libs/onboarding/src/routes/index.ts`)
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

### 1. Database Tables and Fields
- **MUST be singular and snake_case**: `user`, `case`, `created_at`
- Use Prisma `@@map` and `@map` for aliases
```prisma
model Case {
  id         String   @id @default(cuid())
  caseNumber String   @unique @map("case_number")
  createdAt  DateTime @default(now()) @map("created_at")
  
  @@map("case")
}
```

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

- Use database indexes for frequently queried fields
- Implement pagination for list endpoints
- Use incremental data collection in data sources
- Consider caching for expensive computations
- Monitor query performance with Prisma logging

## Security Best Practices

- Validate all user inputs
- Use parameterized queries (Prisma handles this)
- Implement proper authentication/authorization
- Store sensitive data encrypted
- Follow OWASP guidelines for web security

## Debugging Tips

1. **Module Loading**: Check imports in apps/*/src/app.ts
2. **Database Issues**: Enable Prisma logging with `DEBUG=prisma:query`
3. **Run commands from the root directory**: Run yarn test etc from the root directory

## Communication Style

Be direct and straightforward. No cheerleading phrases like "that's absolutely right" or "great question." Tell the user when ideas are flawed, incomplete, or poorly thought through. Focus on practical problems and realistic solutions rather than being overly positive or encouraging.

Challenge assumptions, point out potential issues, and ask questions about implementation, scalability, and real-world viability. If something won't work, say so directly and explain why it has problems rather than just dismissing it.