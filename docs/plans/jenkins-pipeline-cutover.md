# Plan: Jenkins CNP pipeline cutover

## Overview

Make this repo deployable. Everything here is pipeline and chart configuration — **no journey pages, no
copy, no conformance work**. It is deliberately unnumbered rather than `02`, because plans 02, 03 and 04
are already claimed by `01-walking-skeleton.md`'s out-of-scope list (the three remaining journeys, the
remaining defect fixes, and public-facing ingress/WAF). This is orthogonal to all three.

Smaller than the sister repo's cutover, because this repo's chart is already right: `helm/deed-poll-web`
carries `annotations: team: deed-poll` from the template rename. What is missing is a `Jenkinsfile_CNP` —
there has never been one — and what is wrong is the vault secret list, which still names the expressjs
template's App Insights secret and a database this service does not have.

### Source material — read these, do not re-derive them

| What | Where |
|---|---|
| Target state, five decisions, and which repo owns what | `../deed-poll-admin/.business_context/DEED_POLL_INFRA_PLAN.md` |
| The shared root this chart's vault comes from | `../deed-poll-infra/` and its `docs/plans/01-jenkins-and-shared-split.md` |
| A configured `withPipeline` for a Node service | `../deed-poll-admin/Jenkinsfile_CNP` once its own plan has added one; `../apps/pt/pt-frontend/` otherwise |
| This service's architecture decisions, including the no-database one | `CLAUDE.md`, "Architecture decisions" |

### Architecture decisions already taken — implement these, do not revisit

1. **This repo owns no Terraform.** The resource group, Key Vault, App Insights and Redis all live in
   `hmcts/deed-poll-infra`. `infrastructure/` goes, including `redis.tf` — that module has already moved
   to the shared root, because both frontends need Redis and `pt`/`pcs` both put it there.
2. **Jenkins CNP only.** `.github/workflows/` goes entirely, not just the deploy-side files.
3. **Product `deed-poll`, component `web`.** The chart is already `helm/deed-poll-web`; nothing to rename.
4. **This service has no database.** Sessions are in Redis (`@hmcts-cft/express-session-redis`), and
   `CLAUDE.md` decision 1 states persistence belongs to `deed-poll-api`. So `postgres-url` comes out of the
   vault list — reading a database URL this service never opens is how a no-database decision quietly rots.
5. **Secret names are fixed by the shared root** — `app-insights-connection-string`, `redis-url`,
   `web-session-secret`. Read them; do not rename them here.

### Constraints

- **This repo cannot deploy until `deed-poll-infra` has applied once.** The vault is created there and
  **nothing enforces the ordering mechanically**.
- **Do not add a federated-credential or Azure-secret request.** Jenkins authenticates as its own managed
  identity.
- `web-session-secret` does not exist in the vault until the shared root applies, and it is generated
  there rather than supplied by anyone — see `key-vault.tf`. Do not invent a local placeholder.
- **Do not run `yarn dev:up`.** It runs `docker compose up -d`, which collides with the sister repo's
  Postgres and Redis on 5432 and 6379. See `.business_context/PROGRESS.md`.

## Validation Commands
- `yarn lint`
- `yarn build`
- `yarn test`

> All three, every task. `yarn test` runs vitest, which transpiles without type-checking — it passes on
> code `yarn build` rejects. Nothing in this plan should change any of their results except task 4, which
> removes a dependency: if lint or build breaks there, something still imports it.

### Task 1: Add `Jenkinsfile_CNP`

- [ ] Create it with the `Infrastructure` library, `def type = "nodejs"`, `def product = "deed-poll"`, `def component = "web"`, and `withPipeline(type, product, component) { }` with an empty body
- [ ] Confirm `helm/deed-poll-web/Chart.yaml` already declares `annotations: team: deed-poll` — the CNP tooling reads that as the product, and `helm/{product}-{component}` is the convention the chart already satisfies. Change nothing if so
- [ ] Do not add a `Jenkinsfile_nightly`. A nightly pipeline has its own security and cross-browser stages; adding one that has never run means two untested things landing together
- [ ] Mark completed

### Task 2: Fix the vault secret list

`apps/web/helm/values.yaml` names three secrets, and two of them are wrong.

- [ ] Rename `ExpressJsAppInsightsConnectionString` to `app-insights-connection-string`. The old name is the expressjs template's, and all three services now read one shared App Insights. Keep the alias `APPLICATION_INSIGHTS_CONNECTION_STRING` — the application reads that, and it does not change
- [ ] **Remove `postgres-url` / `DATABASE_URL` entirely.** This service has no database (`CLAUDE.md` decision 1). The chart fails on a missing secret, so leaving it would make deployment depend on a resource this service must not use
- [ ] Add `web-session-secret` → `SESSION_SECRET`. Sessions are signed with it, and the sister repo reads `admin-session-secret`: two frontends must not share one signing key, or a forged cookie is portable between a public service and a caseworker one
- [ ] Leave `redis-url` → `REDIS_URL` exactly as it is
- [ ] Check `helm/deed-poll-web/values.template.yaml` and `values.preview.template.yaml` for the same names, and for a `DATABASE_URL` or an ingress host that needs the same treatment
- [ ] Mark completed

### Task 3: Delete `infrastructure/` and `.github/workflows/`

- [ ] Delete `infrastructure/` in full. `redis.tf` has already been copied to `deed-poll-infra` — verify that before deleting, because it is the only file in there with content worth keeping. `postgres.tf` is the one that created a second Postgres server with the same Azure name as the sister repo's, which is the collision that prompted the whole split; it goes with no replacement
- [ ] Delete `.github/workflows/` in full
- [ ] Keep everything else under `.github/`, including `renovate.json`
- [ ] Mark completed

### Task 4: Drop the vestigial database dependency

`apps/web` depends on `@hmcts/postgres-prisma` and never uses it. `.business_context/PROGRESS.md` has
listed this as an in-scope gap since plan 01: it contradicts the no-database decision, and a dependency
present "just in case" is how the decision gets reversed by accident.

- [ ] Confirm nothing under `apps/web/src` imports it. `libs/onboarding` does, and that is template demo content this plan leaves alone
- [ ] Remove it from `apps/web/package.json` and refresh the lockfile
- [ ] Run `yarn install --immutable` afterwards — the check that catches a lockfile disagreeing with its manifests, and the one thing in this task that can fail silently
- [ ] Do **not** remove `libs/postgres-prisma` itself or `apps/postgres`. They are template scaffolding other things still reference, and deleting them is a separate decision
- [ ] Mark completed

### Task 5: Say so in the docs

- [ ] Update `.business_context/PROGRESS.md`: this repo deploys via Jenkins, owns no Terraform, and reads the vault created by `hmcts/deed-poll-infra`, which must apply first
- [ ] Update `CLAUDE.md` if it references a GitHub Actions workflow or `infrastructure/`
- [ ] Note the external dependency this plan leaves: a `cnp-jenkins-config` entry for `hmcts/deed-poll-web`, which cannot be raised before `Jenkinsfile_CNP` exists — task 1. That ordering is why it has not been raised yet
- [ ] Mark completed

## Success criteria

- `yarn lint`, `yarn build` and `yarn test` all pass, and `yarn install --immutable` succeeds.
- `Jenkinsfile_CNP` declares `nodejs` / `deed-poll` / `web`. No `Jenkinsfile_nightly`.
- The vault list is exactly `app-insights-connection-string`, `redis-url` and `web-session-secret`. No
  `postgres-url`, no `ExpressJsAppInsightsConnectionString`.
- No `infrastructure/` and no `.github/workflows/`. `renovate.json` still present.
- `apps/web/package.json` does not depend on `@hmcts/postgres-prisma`.
- Conformance scores unchanged — nothing here touches a page, so a change in SPEC, PARITY, INTEGRITY or
  IMPROVEMENTS means this plan did something it should not have.

## Out of scope for this plan

- **The three remaining journeys (plan 02), the remaining defect fixes (plan 03), and public-facing
  ingress and WAF (plan 04).** Note plan 04 is now narrower than `01-walking-skeleton.md` described: the
  Terraform half of it belongs to `deed-poll-infra`, and what survives is the part specific to a service
  exposed to the internet rather than to `platform.hmcts.net`.
- **Applying anything.** `deed-poll-infra` must apply first, and Jenkins onboarding before that again.
- The `cnp-jenkins-config` entry, the `cnp-flux-config` namespace and HelmRelease, IDAM citizen login, and
  authenticating this app to `deed-poll-api` — the last of which `docs/external-dependencies.md` tracks and
  which is a real outstanding credential, not an optional one.
- `deed-poll-api`'s equivalent cutover, which has its own plan of the same name in that repo.
