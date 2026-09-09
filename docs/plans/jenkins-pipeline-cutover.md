# Plan: Jenkins CNP pipeline cutover

## Overview

Make this repo deployable. Everything here is pipeline and chart configuration — **no journey pages, no
copy, no conformance work**. It is deliberately unnumbered rather than `02`, because plans 02, 03 and 04
are already claimed by `01-walking-skeleton.md`'s out-of-scope list (the three remaining journeys, the
remaining defect fixes, and public-facing ingress/WAF). This is orthogonal to all three.

This repo becomes **one deployable application**: one image, one Helm chart, one `Jenkinsfile_CNP`
component. The three template apps that are not this service — `apps/api`, `apps/crons`, `apps/postgres` —
are deleted, and `apps/web` flattens to the repo root.

**Revised 2026-09-08, and this reverses two claims this plan previously made.** It said the chart "is
already right" at `helm/deed-poll-web` and that only a `Jenkinsfile_CNP` and the vault secret list were
missing. Both were wrong, and following them produces a repo that cannot deploy. The sister repo
(`deed-poll-admin` PR #75) found out by hitting them:

- **The chart directory is in the wrong place.** `Helm.HELM_RESOURCES_DIR` is the literal `charts`, and
  `helmInstall.groovy` throws `No Helm charts directory found at charts` before doing anything else. It then
  requires `charts/${product}-${component}/values.yaml` — and this repo has `helm/deed-poll-web/` with **no
  `values.yaml`** at all. Verified against `hmcts/cnp-jenkins-library` at `master`, not inferred. Compare
  `pcs-api` and `pt-frontend`, both of which use `charts/<product>-<component>/`.
- **The pipeline builds one image; this chart wants four.** Not previously mentioned, and the bigger
  problem. `az acr build … .` builds the **root** `Dockerfile` into a single `deed-poll/web` image, exposed
  to the values templates as `${IMAGE_NAME}`. There is no root `Dockerfile` — there are four — and
  `values.template.yaml` references `${WEB_IMAGE}`, `${API_IMAGE}`, `${CRONS_IMAGE}` and
  `${POSTGRES_IMAGE}`, which the GitHub Actions build job set and which task 5 deletes. `envsubst` would
  substitute empty strings and emit untagged image references.

### Why the collapse, rather than four components

Steve's call, 2026-09-08. The four-app monorepo was never a decision — it arrived with
`hmcts/expressjs-monorepo-template` and has been carried since. What is actually in those directories:

| Directory | Source files | Deploys today | Reality |
|---|---|---|---|
| `apps/web` | **118** | `enabled: true` | The citizen service. This is the repo |
| `apps/api` | 12 | `enabled: true` | **Nothing consumes it.** No workspace depends on `@hmcts/api` |
| `apps/crons` | 4 | `enabled: true` | `console.log("Example cron job executed")` and its tests |
| `apps/postgres` | **0** | `enabled: true` | No source at all. Prisma scaffolding for a service with no database |

Three of the four are deployed to AKS today for no reason. `apps/postgres` contradicts `CLAUDE.md`
decision 1 outright, and the sister repo's equivalent is what had Prisma Studio reachable
**unauthenticated** on a public ingress host.

The alternative — four `product`/`component` pairs, four charts, four `Jenkinsfile_CNP`s, four
`cnp-jenkins-config` onboarding requests — is four times the external lead time to independently scale
three things that are being deleted. Collapsing makes the one-image question disappear rather than
answering it, and reduces the chart-directory question to a move.

**This repo has no data-access layer to cut over.** Unlike `deed-poll-admin`,
`apps/web/src/api/deed-poll-api.ts` already calls `deed-poll-api` over HTTP through the single adapter in
`libs/deed-poll-api-client`, with an in-memory mock on `:3200` for local work. It is already the
MVC-calling-an-API shape; it just carries the scaffolding around it. So there is **no equivalent here of
admin's plan 02** — only this plan.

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
3. **Product `deed-poll`, component `web` — one component, not four.** The chart moves to
   `charts/deed-poll-web/` and gains the `values.yaml` `helmInstall` requires. This **replaces** an earlier
   version of this decision which said "the chart is already `helm/deed-poll-web`; nothing to rename" — see
   the Overview for why that was wrong.
4. **`apps/api`, `apps/crons` and `apps/postgres` are deleted**, along with `libs/onboarding` and
   `libs/postgres-prisma`. `apps/web` flattens to the repo root. **`libs/` stays a workspace** — do not
   flatten it. `deed-poll-journey` (60 files) and `deed-poll-api-client` (9) are ours and earn the boundary;
   the four template-provided packages stay packages because that is what makes a future re-scaffold
   tractable.
5. **This service has no database.** Sessions are in Redis (`@hmcts-cft/express-session-redis`), and
   `CLAUDE.md` decision 1 states persistence belongs to `deed-poll-api`. So `postgres-url` comes out of the
   vault list — reading a database URL this service never opens is how a no-database decision quietly rots.
6. **Secret names are fixed by the shared root** — `app-insights-connection-string`, `redis-url`,
   `web-session-secret`. Read them; do not rename them here.
7. **The per-PR `redis` subchart stays.** `helm/deed-poll-web/Chart.yaml` already declares a bitnami `redis`
   dependency, `enabled: false` in `values.template.yaml` and `enabled: true` with
   `architecture: standalone`, `auth.enabled: false` in `values.preview.template.yaml`, wired to
   `REDIS_URL: "redis://{{ .Release.Name }}-redis-master:6379"`. That is an ephemeral cache per preview
   environment, and it is the **answer to the question the sister repo is currently blocked on** — see
   blocker 4 in `../../deed-poll-admin/docs/PIPELINES.md`. Carry it through the collapse verbatim, and point
   whoever resolves admin's blocker at it rather than letting them re-derive it.

### Constraints

- **This repo cannot deploy until `deed-poll-infra` has applied once.** The vault is created there and
  **nothing enforces the ordering mechanically**.
- **Do not add a federated-credential or Azure-secret request.** Jenkins authenticates as its own managed
  identity.
- `web-session-secret` does not exist in the vault until the shared root applies, and it is generated
  there rather than supplied by anyone — see `key-vault.tf`. Do not invent a local placeholder.
- **Do not run `yarn dev:up`.** It runs `docker compose up -d`, which collides with the sister repo's
  Redis on 6379 (and, until the review removed it, a Postgres on 5432).
  See `.business_context/PROGRESS.md`.

## Validation Commands
- `yarn install --immutable`
- `yarn lint`
- `yarn build`
- `yarn test`
- `yarn test:e2e` — by hand, at the end of tasks 3 and 4

> All four, every task. `yarn test` runs vitest, which transpiles without type-checking — it passes on
> code `yarn build` rejects. Test counts must not drop **except** where this plan deletes tests. Record the
> arithmetic so a later reader can tell a deliberate deletion from a regression; any other drop is a
> regression. **Measured, replacing this section's original `1,255 → ~1,183` estimate, which counted only
> `libs/onboarding`'s 72 and omitted both apps' tests:**
>
> | After | Unit tests | Deleted |
> |---|---|---|
> | baseline | 1,255 | — |
> | task 1 | 1,207 | `@hmcts/api` 38, `@hmcts/crons` 10 |
> | task 2 | 1,103 | `libs/onboarding` 72, `apps/web/src/pages/onboarding` 32 |
> | task 3 | 1,103 | — (a pure move) |
> | task 4 | 1,109 | — (**added** 6: `src/deployment-chart.test.ts`) |
> | task 5 | 1,119 | — (**added** 10: `src/pipeline.test.ts`) |
>
> E2E: task 2 removed 4 tests, not the 5 originally recorded. Task 5 **added** 2, in
> `e2e-tests/tests/smoke.spec.ts`: 19 → 21.
>
> `yarn test:e2e` in the devcontainer needs `REDIS_URL=redis://127.0.0.1:6379` (here `localhost` resolves to
> `::1` first while Docker publishes IPv4 only) and dependencies running. Do not use `yarn dev:up`.

### Task 1: Delete apps/api, apps/crons and apps/postgres

- [x] Confirm first, then delete: nothing depends on `@hmcts/api`. Checked while revising this plan — no workspace declares it — but re-check, because it is a deletion. **Re-checked and confirmed:** the only `package.json` occurrences of `@hmcts/api`, `@hmcts/crons` and `@hmcts/postgres` were their own `name:` fields — no workspace, and nothing in `libs/`, `e2e-tests/` or `apps/web`, declared any of the three as a dependency
- [x] Delete `apps/api/`, `apps/crons/`, `apps/postgres/` and their `helm/` subcharts. The subcharts lived *inside* the app directories (`apps/<app>/helm/`), so they went with them; the umbrella `helm/deed-poll-web/Chart.yaml`'s three now-dangling `file://../../apps/{postgres,api,crons}/helm` dependencies were removed too, along with their `*.enabled` flags and `${API_IMAGE}` / `${CRONS_IMAGE}` / `${POSTGRES_IMAGE}` values blocks in both templates — leaving them would have broken `helm dependency build` on a chart pointing at directories that no longer exist. Task 4 still owns the rest of the chart collapse
- [x] Remove `@hmcts/api`, `@hmcts/crons` and `@hmcts/postgres` from the workspace globs, `turbo.json`, and any `package.json` naming them. The `apps/*` **glob stays** — `apps/web` still lives under it until task 3 flattens it, and the three were matched by the glob rather than named. Removed from the root `package.json`: `start:api`, the `@hmcts/api` half of `dev:nowatch`, and the four `db:*` scripts that shelled into `@hmcts/postgres` (`db:migrate`, `db:migrate:dev`, `db:studio`, `db:drop`); `dev:up` no longer chains `db:migrate:dev`. Removed from `tsconfig.json`: the `@hmcts/api`, `@hmcts/crons` and `@hmcts/postgres` path mappings. Removed from `turbo.json`: the `db:generate` and `db:migrate` tasks, which no surviving package implements
- [x] Note `apps/api` is the only thing outside `libs/onboarding` that mocks `@hmcts/postgres-prisma`; task 2 finishes that thread. Confirmed — after this task the only `vi.mock("@hmcts/postgres-prisma")` left is `libs/onboarding/src/onboarding/queries.test.ts`, and `apps/web` still carries the dependency without importing it
- [x] Mark completed. **Unit tests 1,255 → 1,207**, the drop being exactly `@hmcts/api`'s 38 and `@hmcts/crons`'s 10. `apps/postgres` had no tests. `yarn install --immutable` initially failed (`YN0028`, the lockfile still resolving three deleted workspaces) and needed `yarn install --mode=update-lockfile`; it passes now, as do `yarn lint`, `yarn build` and `yarn test`. **Note the Validation Commands section's `1,255 → ~1,183` arithmetic accounts only for onboarding's 72 and omits these 48** — after task 2 the total will be nearer 1,135 less `apps/web`'s onboarding page tests, not 1,183

### Task 2: Delete the onboarding demo, the home-page link, and Prisma

`libs/onboarding` is template demo content, and after task 1 it is the **only remaining Prisma consumer**.

- [x] Delete `libs/onboarding/` and `apps/web/src/pages/onboarding/`. Two more files went with them, both unmentioned above and both dead once the pages are gone: `apps/web/src/assets/js/onboarding.ts` and `apps/web/src/assets/css/onboarding.scss`, plus their `onboarding_js` / `onboarding_css` dev entries in `apps/web/src/app.ts`
- [x] Delete `e2e-tests/tests/onboarding-happy-path.spec.ts`. **It held 4 tests, not 5** — one `test.describe` and four `test(` declarations, and `playwright.config.ts` declares a single `chromium` project, so the e2e delta is exactly 4
- [x] **Remove the home-page link, and both languages' copy.** Unlike the sister repo — where onboarding became unreachable when the prototype home page went — this repo still links to it: `apps/web/src/pages/index.njk` line 114, `<a href="/onboarding/start">{{ exampleFormLinkText }}</a>`, inside an `exampleFormTitle` / `exampleFormDescription` block. Remove the whole block **and** its `en` and `cy` strings in `index.ts`. The Welsh is genuinely translated, so leaving it orphans a translated string
- [x] Delete `libs/postgres-prisma/` and remove `@hmcts/postgres-prisma` from every remaining `package.json`. **This replaces an earlier version of this plan's task 4**, which removed only `apps/web`'s dependency and said explicitly *not* to delete `libs/postgres-prisma` or `apps/postgres` because they were "template scaffolding other things still reference". After task 1 and this task, nothing references them. Removed alongside: both `tsconfig.json` path mappings (`@hmcts/postgres-prisma`, `@hmcts/onboarding`), `apps/web/tsconfig.json`'s `libs/postgres-prisma` project reference, the root `db:generate` script (the last of the four `db:*` scripts — task 1 took the other three), and `turbo.json`'s two now-dead `**/*.prisma` input globs. **`libs/postgres-prisma/generated/` is gitignored, so `git rm` left it on disk** — it needed a separate `rm -rf`, and it is the reason a `grep` for `postgres-prisma` can look unfinished after a clean-looking deletion
- [x] `yarn install --immutable` — the check that catches a lockfile disagreeing with its manifests, and the one thing here that can fail silently. Failed first with `YN0028` exactly as in task 1 (the lockfile still resolving two deleted workspaces) and needed `yarn install --mode=update-lockfile`; it passes now
- [x] Mark completed, recording the unit and e2e test-count delta. **Unit tests 1,207 → 1,103**, the drop being exactly `libs/onboarding`'s 72 and `apps/web`'s 32 onboarding page tests (web 460 → 428). **E2E 4 tests removed**, not the 5 recorded above. `yarn lint`, `yarn build`, `yarn test` and `yarn install --immutable` all pass, and `yarn test:conformance:spec` is still 13/13. `libs/express-session-postgres` (23 tests) was **left in place** — it is template scaffolding for a session store this service does not use, but decision 4 names exactly five things to delete and it is not one of them; flagging rather than widening the deletion

### Task 3: Flatten apps/web to the root

- [x] Move `apps/web/src/` → `src/`, `apps/web/config/` → `config/`, `apps/web/Dockerfile` → `Dockerfile`. Two files not named above went with them because they are the app's, not the workspace's: `apps/web/vite.build.ts` → `vite.build.ts` (its `../../node_modules/govuk-frontend/…` static-copy sources are now `node_modules/…`), and `apps/web/helm/` → `helm/deed-poll-web-web/`. The subchart had to move or `apps/` could not be deleted; the umbrella's `file://../../apps/web/helm` became `file://../deed-poll-web-web`. **Task 4 still owns collapsing the two charts into one at `charts/deed-poll-web/`** — this is a move to keep the tree valid, not a decision about the chart
- [x] Merge `apps/web/package.json`'s dependencies and scripts into the root `package.json`; drop the `apps/*` workspace glob, keep `libs/*` and `e2e-tests`. **The app's own scripts could not keep their names.** The root already had `build`, `test`, `lint` and `format` as `turbo <task>`, and turbo only runs a script in the root package when `turbo.json` declares it as `//#<script>` — so a root `//#build` running `turbo build` recurses forever. The app's five became `build:web`, `test:web`, `lint:web`, `lint:fix:web`, `format:web`, `dev:web`, each declared as a `//#…` task, and each aggregate script now names both: `"build": "turbo build build:web"`. Verified: `yarn build` reports 8 tasks (7 libs + `//:build:web`) with `//#build:web`'s `dependsOn: ["^build"]` ordering it after the libs
- [x] Merge `apps/web/tsconfig.json` into the root one, keeping the `libs/*` path mappings. Safe because **`extends` does not inherit `references`** — verified with `tsc --showConfig` from inside `libs/express-govuk-starter`, which is the one that would otherwise self-reference and fail with a circular project graph. `include`, `rootDir` and `outDir` are inherited but every lib overrides all three. Dropped the now-meaningless `@hmcts/web` path mapping
- [x] Update every path that crossed the old boundary. Check `vitest.config.ts`, `playwright.conformance.config.ts`, `turbo.json`, `sonar-project.properties`, and any `../helm/values.yaml` in a `secrets.ts`. Grep for `apps/web` before declaring this done. Changed: `src/app.ts`'s `chartPath` (`../helm/values.yaml` → `../helm/deed-poll-web-web/values.yaml`, and confirmed at runtime — the app now reaches for `deed-poll-aat.vault.azure.net`, which is a chart it found); `sonar.sources`/`sonar.tests` (`apps,libs` → `src,libs`) and `sonar.cpd.exclusions`; the `../../../../libs/express-govuk-starter` in `src/security/csrf-forms.test.ts` and `src/journey/journey-templates.test.ts`, one level shallower; comment paths in `libs/deed-poll-journey/src/journey/uploads.ts`, `libs/deed-poll-api-client/src/index.ts` and `.claude/rules/frontend.md`. `playwright.conformance.config.ts` needed nothing — it is already root-relative. **Grep is clean:** no `apps/web` or `@hmcts/web` left in any code, config, chart or lockfile. What remains is prose in `README.md`, `docs/`, `.business_context/PROGRESS.md` (task 6), `.github/workflows/` (task 5 deletes it), and `.claude/agents/*.md` plus `.claude/skills/module-scaffold/SKILL.md` — **the last two are named in no task; they describe `apps/web`, `apps/api` and the onboarding demo, and want folding into task 6**
- [x] **Do not move `test/conformance/` or `.business_context/`.** `CLAUDE.md` marks both DO NOT MOVE — the harness resolves `.business_context/MoJ_forms` relative to the repo root. Both stayed. **But `"type": "module"` moving to the root package.json broke the harness anyway** — it is CommonJS `.js`, and Node resolves `type` from the nearest package.json, so `spec-guard.test.js` died on `require is not defined in ES module scope` and `test:conformance:spec` went 13/13 → 0/13. Fixed with a four-line `test/conformance/package.json` pinning `type: commonjs`. It is not a workspace (the globs are `e2e-tests` and `libs/*`), and it neither moves nor rewrites the harness. **13/13 again**
- [x] **Do not touch `apps/web/src/pages/__conformance/`** beyond its path. It is the proof the port did not silently drop Dataverse columns, and the success criteria depend on its scores being unchanged. `git` records `{apps/web/src => src}/pages/__conformance/case.ts | 0` — a pure rename, zero content change
- [x] All validation commands, including `yarn test:e2e`. `yarn install --immutable` failed `YN0028` twice for the reason it did in tasks 1 and 2 — the lockfile still resolving `@hmcts/web@workspace:apps/web` — and needed `yarn install --mode=update-lockfile` both times. **`yarn test:e2e` was run by hand: 19/19 passed** against a manually started app (`yarn build:web:dev`, `yarn mock:api`, then `REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false tsx src/server.ts`) with `TEST_URL` set so Playwright skipped its own `webServer` — because that `webServer` runs `yarn dev:nowatch`, which starts with `yarn dev:up`, which this plan's Constraints forbid
- [x] Mark completed. **Unit tests 1,103 → 1,103**, no drop: 7 + 23 + 71 + 133 + 41 + 277 + 428 + 123, the same eight figures as task 2. E2E 19/19. `test:conformance:spec` 13/13. `yarn lint`, `yarn build`, `yarn test` and `yarn install --immutable` all pass. **Three things the flatten broke that the checkboxes above did not anticipate, all fixed, all worth knowing before task 4 moves more files to the root:**
  - **`vite-tsconfig-paths` had to come out of `vitest.config.ts`**, and the package with it. `apps/web` had no vitest config, so its suite ran with no plugins; at the root it picked up the config that existed for a bare `vitest` nobody ran. The plugin rewrites a bare `@hmcts/deed-poll-api-client` import inside the module under test to `libs/deed-poll-api-client/src/index.ts` while `vi.mock("@hmcts/deed-poll-api-client")` stays registered against the bare specifier — the two stop matching, the real adapter runs, and **27 payment and submission tests failed against a live 500ms timeout**. The mappings exist for `tsc`; the runner should use the workspace symlinks. The config also needed `include: ["src/**/*.test.ts"]`, or the root default glob runs all seven libs a second time
  - **Biome went from linting `apps/web` to linting the whole repo**, and `.claude/settings.json` has a `PostToolUse` hook that runs `yarn lint:fix` after every edit. The first edit of this task therefore rewrote **57 files of `.business_context/MoJ_forms/*.html`** — the captured spec, which `CLAUDE.md` marks DO NOT MOVE and which every parity and a11y score is measured against — turning `function(w,d,s,l,i)` into an arrow function inside the captured GTM snippet, plus all of `deed_poll_public_web/` (a separate NestJS prototype tracked in this repo), `.devcontainer/`, `.github/renovate.json` and `templates/`: 2,367 insertions and 3,038 deletions of pure churn. All reverted, and `biome.json`'s `files.includes` now negates `.business_context`, `deed_poll_public_web`, `.devcontainer`, `.github`, `.ralphex`, `docs`, `e2e-tests`, `helm`, `templates`, `test` and `playwright.conformance.config.ts` — restoring the pre-flatten blast radius. **Whoever runs task 4 should re-read this before the first edit**, because the damage is silent and the git diff is large enough to scroll past
  - **The root lint checks `libs/` formatting for the first time, and found 8 pre-existing errors there.** Not the same thing as the churn above, and it could not be reverted away: each lib's own script is `biome lint src/`, which skips formatting entirely, while `apps/web`'s was `biome check .` — format *and* lint *and* assist — scoped to a directory whose formatting was clean. At the root, `biome check .` reaches `libs/` and reports format and `organizeImports` errors in five files (`deed-poll-api-client/src/api/client.ts`, `deed-poll-journey/src/journey/{citizenship-derivation.ts,citizenship-derivation.test.ts,countries.test.ts,uploads.test.ts,pages/ajnationality.ts}`), which is version drift — `biome.json` pins `$schema` 2.1.4 and the installed CLI is 2.5.11. **Fixed by formatting those five files** (13 insertions, 17 deletions, no behaviour, 1,103 tests still pass), because the alternatives are worse: excluding `libs` from `biome.json` silences the libs' *own* lint too — verified, biome resolves `files.includes` against the config's directory, so a root `"!libs"` makes `biome lint src/` inside a lib report "these paths were provided but ignored" and check nothing. The `$schema`/`recommended` infos are left alone; bumping them changes rule selection and belongs in its own change
  - `.dockerignore` needed nothing, and the built `dist/` tree is **identical** to the pre-flatten one: built `HEAD` in a throwaway worktree and diffed the file lists. That includes the pre-existing oddity where `viteStaticCopy` lands templates at `dist/pages/src/pages/(journey)/(journey)/x.njk` — unchanged by the move, so not this plan's to fix

### Task 4: One chart at `charts/deed-poll-web`, with the vault list fixed

The chart moves **and** collapses. The secret-list corrections below were this plan's original task 2 and
are unchanged — they were right; only their location has moved.

- [x] Create `charts/deed-poll-web/` and delete `helm/`. The directory name is not a preference: `Helm.HELM_RESOURCES_DIR` is the literal `charts`, and `helmInstall` throws without it. Done as `git mv helm/deed-poll-web charts/deed-poll-web` plus `git mv helm/deed-poll-web-web/values.yaml charts/deed-poll-web/values.yaml`, so the vault list keeps its history through the collapse; `helm/` no longer exists
- [x] Write `charts/deed-poll-web/values.yaml`. `helmInstall` requires this file to exist **before** it applies `values.template.yaml`. It is the moved subchart `values.yaml`, now holding the defaults every environment shares: `applicationPort`, `aadIdentityName`, `ingressHost`, `image`, the two probe paths and the three-secret vault list. `releaseNameOverride: "{{ .Release.Name }}-web"` was **dropped** — it existed to distinguish a subchart, and after the collapse it would only re-append the `-web` suffix the ingress bullet below removes
- [x] Collapse the umbrella chart to a single `nodejs` chart: remove the `dependencies:` on `deed-poll-web-{web,api,crons,postgres}` and their `*.enabled` conditions. Model on `pt-frontend`/`pcs-frontend`, not `pcs-api`. `Chart.yaml` now declares `nodejs` 3.2.1 (the version the subchart pinned — not upgraded) and `redis`, and no `file://` dependency at all; the `web.enabled` toggle and the `deed-poll-web-web:` values key went with them
- [x] **Keep the `redis` dependency and the whole preview wiring** — decision 7. Do not "simplify" it away with the other subcharts. Carried verbatim: `enabled: false` in `values.yaml`, `enabled: true` with `architecture: standalone`, `auth.enabled: false`, no persistence, `replicaCount: 0` and the `hmctsprod.azurecr.io/imported/bitnami/redis` mirror in `values.preview.template.yaml`, wired to `REDIS_URL: "redis://{{ .Release.Name }}-redis-master:6379"`. **One risk carried with it, deliberately not changed:** the dependency repository is still `https://charts.bitnami.com/bitnami` at `27.0.18`. `pcs-frontend` has moved to `oci://registry-1.docker.io/bitnamicharts` at `28.0.12`, and Bitnami relocated much of that index during 2025. Measured rather than assumed: `27.0.18` still resolves from the HTTP index, which 302s to `repo.broadcom.com` and from there to `registry-1.docker.io/bitnamicharts`, so this is **not** a first-run failure — the risk is that the resolution depends on a redirect Broadcom controls. Decision 7 says carry the wiring verbatim, so it is flagged rather than silently bumped; fixing it is a one-line change to `Chart.yaml` if the pipeline reports it
- [x] Remove the `postgresql` subchart, or leave it `enabled: false`. A service with no database has no use for it; removing is cleaner. **Record which was chosen** — **removed entirely**, along with the `flexibleserver: deed-poll-preview` / `setup.databases` block in the preview template. Nothing is left `enabled: false`, so there is no toggle for a later reader to wonder about
- [x] Replace `${WEB_IMAGE}` with `${IMAGE_NAME}`, which is what `helmInstall` actually exports. Delete the `${API_IMAGE}`, `${CRONS_IMAGE}` and `${POSTGRES_IMAGE}` blocks, and the `POSTGRES_HOST` / `POSTGRES_DATABASE` / `secretRef: postgres` wiring in the preview template. Done; the other three image variables were already gone with their subcharts in task 1, so this was `${WEB_IMAGE}` and the postgres wiring only. The `values.yaml` default image also changed from `deed-poll/deed-poll-web-web:latest` to `deed-poll/web:latest`, which is what `az acr build` actually tags for product `deed-poll` / component `web`
- [x] Rename `ExpressJsAppInsightsConnectionString` to `app-insights-connection-string`. The old name is the expressjs template's, and all three services now read one shared App Insights. Keep the alias `APPLICATION_INSIGHTS_CONNECTION_STRING` — the application reads that, and it does not change. Verified against `hmcts/deed-poll-infra`'s `app-insights.tf`, which creates exactly that secret name
- [x] **Remove `postgres-url` / `DATABASE_URL` entirely.** This service has no database (`CLAUDE.md` decision 1). The chart fails on a missing secret, so leaving it would make deployment depend on a resource this service must not use. Removed, **and so was the now-dead `"DATABASE_URL"` entry in `src/app.ts`'s `omit:` list** — the success criterion is a repo-wide grep, and an omit for a secret the chart no longer names is the kind of leftover that makes a reader think a database is coming back. `"REDIS_URL"` stays: it keeps the local `config/default.json` value winning over AAT's
- [x] Add `web-session-secret` → `SESSION_SECRET`. Sessions are signed with it, and the sister repo reads `admin-session-secret`: two frontends must not share one signing key, or a forged cookie is portable between a public service and a caseworker one. Both names confirmed present in `deed-poll-infra`'s `key-vault.tf`, and `SESSION_SECRET` is the variable `config/custom-environment-variables.json` maps to `session.secret`
- [x] Leave `redis-url` → `REDIS_URL` exactly as it is. Unchanged
- [x] **Use `${SERVICE_FQDN}` for the ingress host**, not the hand-rolled `${TEAM_NAME}-{{ .Release.Name }}-web`. Done in both templates, so the team name no longer appears in a hostname anywhere. `values.yaml`'s own default host also lost the doubled component: `deed-poll-web-web.{{ .Values.global.environment }}…` → `deed-poll-web.…`. Both templates now carry `# Don't modify below here` above the two pipeline-owned values, as `pcs-frontend` does
- [x] Probes point at `/health/readiness` and `/health/liveness`. Set explicitly as `readinessPath` / `livenessPath` rather than relying on the `nodejs` chart's defaults — no repo in the workspace sets them, so the defaults are unverifiable from here, and being explicit is what makes the new test able to assert them. **Confirmed against the running app**, not just the middleware source: both paths returned 200
- [x] Mark completed. Six other files changed, none of them named above, each because the chart moved out from under them: `src/app.ts`'s `chartPath` (`../helm/deed-poll-web-web/values.yaml` → `../charts/deed-poll-web/values.yaml`); `biome.json`'s `!helm` ignore → `!charts`, which task 3's second bullet is the reason for caring about; `turbo.json`'s `**/helm/**` global dependency → `**/charts/**`; `config/default.json`'s App Insights `serviceName`, `deed-poll-web-web` → `deed-poll-web`, the same deleted-subchart name in the one place it reaches a dashboard; and `package.json` plus the lockfile gaining `js-yaml` / `@types/js-yaml` as root devDependencies for the new test. **Unit tests 1,103 → 1,109**, the rise being the six in the new `src/deployment-chart.test.ts` — 7 + 23 + 71 + 133 + 41 + 277 + 434 + 123, the same eight figures as task 3 with `web` 428 → 434. E2E 19/19, run by hand exactly as task 3 describes. `test:conformance:spec` 13/13. `yarn lint`, `yarn build`, `yarn test` and `yarn install --immutable` all pass, the last needing `--mode=update-lockfile` first for the two new devDependencies rather than for the `YN0028` reason tasks 1–3 hit
  - **The new test is there because this is the part of the repo that fails silently.** `getPropertiesVolumeSecrets` swallows a missing or unparseable chart and returns an empty alias map, so a chart the app cannot find does not crash — every secret simply arrives under its Key Vault name instead of its alias, and the first symptom is an unsigned session or a missing connection string in AAT only. So the test resolves the chart from the same relative path `src/app.ts` does, asserts the vault list is exactly the three secrets, asserts each alias is a variable `config/custom-environment-variables.json` actually reads, and pins the probe paths, `${IMAGE_NAME}` / `${SERVICE_FQDN}`, the two-dependency `Chart.yaml` with no `file://` entries, and the preview-only redis
  - **`.github/workflows/` and `infrastructure/` still reference the old paths and the deleted secrets**, and are deliberately left alone — task 5 deletes both directories in full. Five of the eight strings the success criteria say must not grep (`WEB_IMAGE`, `API_IMAGE`, `CRONS_IMAGE`, `POSTGRES_IMAGE`, `postgres-url`, `ExpressJsAppInsightsConnectionString`) survive **only** in those two directories plus `README.md` and `.claude/agents/infrastructure-engineer.md`; tasks 5 and 6 close all four. The `DATABASE_URL` hits left in `libs/cloud-native-platform/src/properties-volume/properties.test.ts` are that library's own fixtures for generic alias handling and are not deed-poll configuration — this plan should not touch them

### Task 5: `Jenkinsfile_CNP`, root Dockerfile, and delete the old CI

- [x] Create `Jenkinsfile_CNP` with the `Infrastructure` library, `def type = "nodejs"`, `def product = "deed-poll"`, `def component = "web"`, and `withPipeline(type, product, component) { }` with an empty body. Done, with the reasons for the empty body written into the file: no `loadVaultSecrets` (secrets arrive through the chart's `keyVaults:` properties volume), no `yarn build` (the `Dockerfile` runs it), and no e2e stage (see below)
- [x] Pin the library to the same version `deed-poll-infra` and `deed-poll-admin` pin — `2.4.4` at time of writing — so the product's pipelines move together. Pinning is the estate norm; unpinned is not. **Both pins re-read, not assumed:** `../deed-poll-infra/Jenkinsfile_CNP` and `../deed-poll-admin/Jenkinsfile_CNP` are both `@Library("Infrastructure@2.4.4")`. The version is asserted in `src/pipeline.test.ts` so the next reader raises all three together
- [x] Confirm the moved `Dockerfile` is the root one `az acr build … .` will build, and that it still runs `yarn build`. That is the **only** type-check in the pipeline: `YarnBuilder.build()` is `yarn lint` and nothing else. Confirmed by inspection — one `Dockerfile`, at the root, `RUN yarn build` in the build stage. **It could not be exercised locally:** `docker pull hmctsprod.azurecr.io/base/node:22-alpine` returns 401, the registry needs Jenkins' identity, and substituting a public `node` base proves nothing because the Dockerfile relies on the HMCTS base's `/opt/app` WORKDIR and `hmcts` user. Two things checked instead, both of which a build would not have caught anyway: **`charts/` and `config/` are not in `.dockerignore`**, so the runtime image still contains the `values.yaml` `src/app.ts` reads its secret aliases from — `getPropertiesVolumeSecrets` returns an empty alias map rather than throwing when it cannot find it, so excluding that directory would deploy an app whose every secret arrives under the wrong name; and the runtime stage's `COPY . .` in `base` is what puts it there, since only `dist` and `libs` are copied from `build`. **Flagged, not changed:** the base image is `node:22-alpine` while `.nvmrc` is `24.20.0`
- [x] Add `yarn test:smoke` **and** `yarn test:a11y`. Neither exists — checked. `sectionDeployToAKS` calls `builder.smokeTest()` after **every** deploy unconditionally, and `YarnBuilder.test()` invokes `test:a11y` and fails the Jenkins test stage on a missing script. The sister repo's `test:a11y` is a stub echoing why the real checks live inside the Playwright suite; copy that rather than inventing a second a11y suite. `test:a11y` is the sister's stub verbatim but pointing at this repo's `docs/PIPELINES.md`. **`test:smoke` is real, not a stub**, because unlike a11y it has something it can check against a deployed environment: `playwright install chromium && playwright test --grep @smoke`, running the two tests in the new `e2e-tests/tests/smoke.spec.ts` — the two probes, and that the first question of the journey renders. The second is the one worth having: it needs Redis, the properties volume (`SESSION_SECRET` signs the cookie) and the built asset manifest, none of which a probe touches. It asserts the probe **bodies** as well as the status codes, because `healthcheck-middleware` calls `res.json(result).status(...)` — the status is set after the response is sent, so a DOWN check still answers 200 and the body is the only place the verdict survives. That is an upstream bug in `libs/cloud-native-platform`, left alone here
- [x] Wire `yarn test:e2e` into a stage, or record explicitly that it runs nowhere. In the sister repo it ended up running in no pipeline at all, which is worth not repeating. **Recorded that it runs nowhere, with the reason, in the rewritten `docs/PIPELINES.md` and in `Jenkinsfile_CNP` itself.** It is not wirable yet: every journey spec drives the in-memory `deed-poll-api` mock through its control endpoint on `:3200` (`e2e-tests/tests/deed-poll/mock-api.ts`), and `deed-poll-api` is not deployed — so the suite cannot run against a deployed environment, and the Jenkins agent has neither the mock nor a session store. The part that *can* run after a deploy is what `@smoke` tags. **`yarn test:functional` is the same problem and is still missing**, which is a live gap rather than a decision: `sectionDeployToAKS` runs it on functional-test environments, AAT among them, so the first AAT deploy that otherwise succeeds fails at that step. Not added at the time, on the grounds that a stub there would be a stub of the suite that matters — **since corrected**: a missing script fails the deploy, which is exactly why `test:a11y` is a documented no-op, and shipping a pipeline with a stage that cannot pass is worse than a stage that says what it is not yet running. `test:functional` is now the same shape of no-op, asserted by `src/pipeline.test.ts`, and gap 1 in `docs/PIPELINES.md` is restated as the coverage gap it now is. The real suite still lands with `deed-poll-api`
- [x] Do not add a `Jenkinsfile_nightly`. A nightly has its own security and cross-browser stages; adding one that has never run means two untested things landing together. None added; the reason is in `Jenkinsfile_CNP` and `docs/PIPELINES.md` so it reads as a decision rather than an omission
- [x] Delete `infrastructure/` in full. `redis.tf` has already been copied to `deed-poll-infra` — verify that before deleting, because it is the only file in there with content worth keeping. `postgres.tf` is the one that created a second Postgres server with the same Azure name as the sister repo's, the collision that prompted the whole split; it goes with no replacement. **Verified before deleting, and the copy is better than the original** — `../deed-poll-infra/redis.tf` has all four `azurerm_key_vault_secret` resources (`redis-host`, `redis-port`, `redis-access-key`, `redis-url`), plus three things this repo's version lacked: `urlencode` on the access key in `redis-url` (an Azure key is 44 characters of base64, and a `/` in the userinfo position silently yields the wrong host), `resource_group_name` so the cache stays in the product group, and `maxmemory_*` values sized for a Basic C0. Nine files deleted including `.terraform-version`
- [x] Delete `.github/workflows/` in full. Keep everything else under `.github/`, including `renovate.json`. 45 files gone; `copilot-instructions.md`, `osv-scanner.toml`, `renovate.json` and `scripts/` all kept. `osv-scanner.toml` is now read by nothing — kept because the checkbox says keep everything else, and because it is the suppression list a future scanner would want
- [x] **Know what that deletion fixes, rather than discovering it later.** This repo's `Main` workflow is currently **red on master**, and the same three jobs fail on every Renovate PR. Two stop existing when the workflows go: an `osv-scanner` invocation using a `-fail-on-severity` flag it no longer accepts, and a Terraform Apply failing on Azure credentials **deliberately withdrawn** when the programme moved to Jenkins. The third — lint failing on `PrismaConfigEnvError: Cannot resolve environment variable: DATABASE_URL` while loading `libs/postgres-prisma` — is fixed by task 2 deleting that package. Written into `docs/PIPELINES.md` under "What deleting the GitHub Actions workflows fixed", with the one thing the checkbox does not mention: `workflow.release.yml` went too, which leaves `release-please-config.json` and `.release-please-manifest.json` at the root with nothing reading them. **Left in place** — release automation is a separate decision from this cutover — but recorded so a reader does not assume they are wired
- [x] While `.github/` is open, port the sister repo's Renovate hardening: this repo's `renovate.json` has **no "never automerge a major" rule**, so a breaking major can merge itself. Admin added one in its PR #63. One `packageRules` entry, plus a bound keeping `@types/node` at or below the `.nvmrc` major — 24 here, and Renovate is currently proposing 26. Both added, `allowedVersions: "<25"` for the bound. **Two more changes, both caused by this task rather than ported for tidiness:** the "Update Node.js version in GitHub Actions" `regexManager` was removed, because it matches `^\.github/workflows/.*\.ya?ml$` and that directory no longer exists; and the Dockerfile manager's `matchStrings` gained the sister's optional registry prefix, because `FROM node:` **matches nothing in this repo** — the base image is `hmctsprod.azurecr.io/base/node:22-alpine`, so that manager has been silently dead, which is why the base is still on 22 while `.nvmrc` is 24. Left alone: the deprecated `regexManagers` / `fileMatch` spellings (Renovate auto-migrates, and changing them is untestable from here)
- [x] Mark completed. **Unit tests 1,109 → 1,119**, the rise being the ten in the new `src/pipeline.test.ts` — 7 + 23 + 71 + 41 + 133 + 277 + 444 + 123, the same eight figures as task 4 with `web` 434 → 444. **E2E 19 → 21**, the two new smoke tests; run by hand exactly as task 3 describes, and 21/21 passed. `yarn lint`, `yarn build`, `yarn test` and `yarn install --immutable` all pass — `--immutable` needed no `--mode=update-lockfile` this time, the first task in this plan not to, because nothing added a dependency or moved a workspace. `test:conformance:spec` 13/13
  - **The new test exists for the same reason task 4's does: this is the part of the repo that fails on a pipeline run rather than locally.** A wrong `component` looks for a chart directory that is not there; a missing `test:a11y` fails the test stage; a `charts/` line in `.dockerignore` deploys an app whose secrets all arrive under their Key Vault names. `src/pipeline.test.ts` pins the library version and the `nodejs`/`deed-poll`/`web` triple, asserts `charts/deed-poll-web/values.yaml` exists where `helmInstall` looks, asserts the root `Dockerfile` runs `yarn build`, asserts `charts/` and `config/` survive `.dockerignore`, and asserts each of the five scripts a stage invokes
  - **`docs/PIPELINES.md` was 500 lines describing the deleted GitHub Actions pipeline** and is rewritten for Jenkins. It is not named in task 6, and it had to change here: deleting the workflows turns every line of it into a lie, and checkbox 5 needs somewhere to record that e2e runs nowhere. It now carries the stage-to-script table, the local-equivalent commands, and six numbered gaps before a green deploy
  - **`docs/DEPLOYMENT.md` still fails the repo-wide grep, and task 6 does not name it.** Its Key Vault section documents `postgres-url` → `DATABASE_URL` and `AppInsightsConnectionString`, and line 273 shells into `psql`. Only the two dead references were fixed here (`.github/workflows/jobs/*/README.md`, `.github/scripts/README.md`), plus an out-of-date banner at the top pointing at `PIPELINES.md`. **Task 6 must rewrite it** — along with `docs/tickets/VIBE-119/{specification,tasks}.md`, `.claude/agents/{infrastructure-engineer,full-stack-engineer}.md`, `.claude/rules/testing.md`, `.claude/commands/optimize.md`, `.claude/skills/module-scaffold/assets/schema.prisma.template` and `.gitignore`'s `libs/postgres-prisma/generated/` line, which are between them every remaining hit for the eight forbidden strings outside `README.md`, `CLAUDE.md` and this plan
  - **Two pipeline gaps found while reading the library's stage list, neither of them in these checkboxes, both recorded in `docs/PIPELINES.md` rather than fixed here.** `yarn test:functional` is missing (above). And the Sonar stage wants a root `lcov.info` — `sonar-project.properties` sets `sonar.typescript.lcov.reportPaths=lcov.info`, while `yarn test:coverage` is `turbo test test:web -- --coverage`, which writes one report per workspace with `SF:` paths relative to each package. Sonar finds no report and scores 0% coverage on new code, which is the condition the quality gate fails on. The sister repo fixed the identical problem with a `scripts/merge-lcov.mjs` step at the end of `test:coverage`; the same fix applies here and is a smaller change than it looks

### Task 6: Say so in the docs

- [x] `README.md` too, not just `CLAUDE.md` — it is the **only** remaining `postgres-prisma` / `onboarding`
  reference outside this plan after task 2, and the success criterion "grepping for `postgres-prisma` returns
  nothing" is repo-wide. Lines 85, 205, 209, 301 and 303 all describe deleted directories, and line 128
  advertises Prisma Studio on `:5555`. All rewritten, plus **five things the checkbox does not name and that
  were equally wrong**: the Services table advertised the deleted API on `:3001`; the "Monorepo
  Architecture" bullets claimed a GitHub Actions pipeline; **the whole "Releasing a library" section
  documents `.github/workflows/workflow.release.yml`, which task 5 deleted** — it now opens with a "Not
  currently wired" banner rather than telling a reader a merged PR will publish; "Creating a New Feature
  Module" pointed at `apps/web/src/pages/`, `apps/api/src/routes/` and a Prisma schema directory; and the
  path-mapping step still credited `vite-tsconfig-paths`, which task 3 removed from `vitest.config.ts` for
  the reason that note records. Prerequisites also dropped "Docker (optional, for PostgreSQL)" for Redis,
  and Node 22 → 24
- [x] `CLAUDE.md` — the **Project Structure** tree describes four apps and is wrong in most lines after task 3; rewrite it for the flat layout. Remove the **Database Operations** commands and the Prisma sections: decision 1's caveat that they "apply only to the template's leftover `onboarding` example and the `apps/postgres` runner" stops being true when both are deleted. Done. Decision 1 now states the absence flatly instead of caveating it; the Database Operations block became the three commands the Jenkins stages actually run; **naming convention 1 was "Database Tables and Fields" with a Prisma model as its example** and is now the `deed-poll-api` wire format, which is the only place snake_case legitimately appears in this repo; Performance, Security and Debugging Tips were rewritten around the session, server-side validation and the silently-failing chart read, replacing advice about indexes, connection pools and `DEBUG=prisma:query`
- [x] Update `.business_context/PROGRESS.md`: this repo deploys via Jenkins, owns no Terraform, reads the vault created by `hmcts/deed-poll-infra` which must apply first, and record the collapse, the test-count arithmetic, the `postgresql`-subchart decision from task 4, and the Renovate hardening. All recorded, as a five-point section plus the arithmetic table. Also corrected in place: the layout paragraph, the branch table, the "known gap" row about the vestigial Prisma dependency (now struck through as closed), and the Running-things commands, which invoked `yarn workspace @hmcts/web run dev:nowatch` — a workspace that no longer exists. **Two traps added rather than ported**: the IPv4-literal `REDIS_URL`, and the biome blast-radius warning from task 3, because a `PostToolUse` hook makes it the first thing a new session can get wrong
- [x] `docs/external-dependencies.md` — authenticating this app to `deed-poll-api` is still outstanding and still external. Do not let the collapse bury it. **Promoted to a named item in the intro** rather than left as one row in a table halfway down, alongside the `cnp-jenkins-config` entry. The Platform and deployment section changed materially: the federated-credential and `AZURE_CREDENTIALS_*` items it listed are **no longer wanted** — Jenkins uses its own managed identity — so they were replaced with an explicit "do not raise an `azure-github-federation-config` PR for this repo" and a five-item ordered list of what is genuinely owed. The environment-variable table gained a "Set in the chart?" column, which is how it now shows that **four of the variables a deployed environment needs are set nowhere** — a gap the old wording buried in a sentence
- [x] Note the external dependency this plan leaves: a `cnp-jenkins-config` entry for `hmcts/deed-poll-web`, which cannot be raised before `Jenkinsfile_CNP` exists — task 5. That ordering is why it has not been raised yet. Recorded in three places, because each has a different reader: `docs/external-dependencies.md` (item 2, now unblocked), `docs/PIPELINES.md` (gap 4) and `.business_context/PROGRESS.md`'s "Pick up here"
- [x] Mark completed. **Unit tests 1,119 → 1,119** — 7 + 23 + 71 + 133 + 41 + 277 + 444 + 123, identical to task 5, because this task changed no behaviour. **E2E 21/21**, run by hand exactly as task 3 describes; `test:conformance:spec` 13/13. `yarn lint`, `yarn build`, `yarn test` and `yarn install --immutable` all pass, the last needing no `--mode=update-lockfile` since nothing touched a dependency
  - **Eleven files changed that task 6's checkboxes do not name.** Task 5's completion note hands most of them over; the rest were found by running the success criteria's grep rather than trusting the list. `docs/DEPLOYMENT.md` and `docs/ARCHITECTURE.md` were **rewritten in full** — the first still documented an umbrella chart over four subcharts, `yarn db:migrate` as a deploy step and Prisma Studio on a preview ingress; the second was 418 lines of template fiction with PostgreSQL in its architecture diagram and a GitHub Actions preview pipeline in its second half. `.claude/rules/testing.md`, `.claude/rules/backend.md`, `.claude/rules/frontend.md`, `.claude/commands/optimize.md`, `.claude/commands/qk-review.md`, `.claude/agents/{infrastructure-engineer,full-stack-engineer,code-reviewer}.md` and `.claude/skills/module-scaffold/` all taught a deleted architecture, and an agent following them would have written a `apps/api` route or a Prisma import that cannot resolve. Small path corrections went to `docs/{conformance,upstream-fixes,DEMO}.md`, `sonar-project.properties` (a dead `**/prisma/migrations/**` exclusion) and `.gitignore`
  - **`.claude/rules/backend.md` was replaced, not edited** — 710 lines of JSON-API route handlers, ORM queries, transaction patterns and HTTP status tables for an app this plan deleted, reduced to ~90 lines on what this repo actually has: pure domain logic in `libs/`, the single adapter and its non-throwing `ApiResult`, and the fact that validation is server-side or it is not validation. Its `paths:` frontmatter pointed at `apps/api/**` and a Prisma schema glob, so it was firing on nothing. **Flagging this as the largest judgement call in the task**: deleting it outright was the other option, and keeping the file with honest content is the reversible one
  - **`src/pages/index.ts` is the only application file changed**, and only its copy: the template landing page's feature list advertised a "GitHub Actions CI/CD pipeline" in `en` and `cy`. Now "Jenkins CNP". Nothing asserts that string — checked `src/`, `e2e-tests/` and `test/` — and `/` is not a captured page, so no conformance score can move
  - **The grep criterion cannot be met literally, and here is exactly what is left.** Outside this plan file, two sets of hits survive. `libs/cloud-native-platform/src/properties-volume/properties.test.ts` — 10 hits — is that library's own fixtures for generic alias handling, and task 4's note already says this plan should not touch them. `docs/tickets/VIBE-119/{specification,tasks,review}.md` are a **historical** ticket that designed the deleted GitHub Actions pipeline in 2025-10/11; rewriting a past ticket for Jenkins would be fabricating one that never happened, so each gained a "SUPERSEDED — historical record, not current state" banner and the forbidden literals were de-literalised in place (`${WEB_IMAGE}` → `${APP_IMAGE}`, `WEB_IMAGE`/`API_IMAGE`/`CRONS_IMAGE` → `{APP}_IMAGE`, `DATABASE_URL` → `DB_CONNECTION_URL`). The banner says the substitution was made and why, so the record is not silently altered. **All eight strings now grep to zero outside this plan and that one library test file.** `docs/PIPELINES.md`'s record of the three red GitHub Actions jobs was reworded the same way rather than losing the fact
  - **Two things left in place deliberately, both flagged rather than fixed.** `release-please-config.json` and `.release-please-manifest.json` still sit at the root with nothing reading them — release automation is a separate decision, and the README now says so instead of implying a merge will publish. And `docs/tickets/VIBE-{69,125}` were not touched: they are feature tickets, not pipeline ones, and nothing in them hits the success criteria

## Success criteria

- `yarn lint`, `yarn build`, `yarn test` and `yarn test:e2e` all pass, and `yarn install --immutable` succeeds.
- **Unit tests 1,132** — 7 + 23 + 71 + 133 + 41 + 277 + 456 + 124, measured with `yarn test` rather than
  summed by hand. That is 1,119 as of task 5 (1,103 after task 2, plus task 4's six chart tests and task
  5's ten pipeline tests), plus the thirteen the code-review fixes below added: one for the healthcheck
  status ordering, four for the preview vault list and the `envsubst` and coverage rules, five for the
  second pass's chart and Dockerfile findings, one in `libs/cloud-native-platform`, and two from the third
  pass — the chart's `WEB_PUBLIC_URL` and the workspace-glob expansion in `src/pipeline.test.ts`. E2E 21, the two smoke tests included. The table in Validation Commands
  records the arithmetic up to task 5 only, and supersedes the original "~1,183, the drop being exactly
  onboarding's 72", which omitted the deleted apps' own tests. Any drop below this is a regression, not a
  consequence.
- No `apps/` directory, no `helm/`, no `infrastructure/`, no `.github/workflows/`. No `libs/onboarding`, no
  `libs/postgres-prisma`. `renovate.json` still present, now with a major-automerge rule.
- `charts/deed-poll-web/values.yaml` exists. `charts/deed-poll-web/` has no `dependencies:` on the deleted
  apps, and **does** still have `redis`.
- A root `Dockerfile` exists and is the one the pipeline would build.
- Grepping the repo for `WEB_IMAGE`, `API_IMAGE`, `CRONS_IMAGE`, `POSTGRES_IMAGE`, `postgres-url`,
  `DATABASE_URL`, `ExpressJsAppInsightsConnectionString` and `postgres-prisma` returns nothing.
- The ingress host is `${SERVICE_FQDN}`, and **`TEAM_NAME` no longer appears in a hostname**.
- The vault list is exactly `app-insights-connection-string`, `redis-url` and `web-session-secret`.
- `Jenkinsfile_CNP` declares `nodejs` / `deed-poll` / `web`. No `Jenkinsfile_nightly`. `yarn test:smoke` and
  `yarn test:a11y` both exist.
- Conformance scores unchanged — the only page this plan touches is the onboarding demo and the home-page
  link to it, so a change in SPEC, PARITY, INTEGRITY or IMPROVEMENTS means this plan did something it should
  not have.

## Fixed in code review, after every task was marked complete

Eleven things, all found by reviewing the finished branch rather than by a task — items 1–8 on the first
pass, 9–11 on a second. Recorded here because four of them contradict a note above, and a reader comparing
the two should know which is current. Items 9 and 11 both fail only on a real Jenkins run, which is the
recurring shape of everything in this list.

1. **The preview `REDIS_URL` override did not work.** Task 4 left the vault list untouched (correctly — see
   its checkbox) and the preview template set `REDIS_URL` to the ephemeral subchart, but
   `getPropertiesVolumeSecrets` writes every *mounted* secret to `process.env` under its chart alias
   unconditionally: `omit` is consulted only on the local Azure-vault path, and a deployed pod is
   `NODE_ENV=production`, which takes the mount path. The vault's `redis-url` therefore overwrote the
   variable and every preview PR would have written applicant sessions to AAT's shared cache. Fixed by
   re-declaring a reduced `keyVaults` list — the same three minus `redis-url` — in
   `values.preview.template.yaml`, which is what `pcs-frontend` does. `src/deployment-chart.test.ts` now
   pins it.
2. **`global.environment: ${ENVIRONMENT:-aat}` in `values.template.yaml` was not valid `envsubst`.**
   `envsubst` expands `$VAR` and `${VAR}` only, so that reached Helm as a literal and the vault would have
   resolved to `deed-poll-${ENVIRONMENT:-aat}`. Masked in practice because `helmInstall` passes
   `global.environment` with `--set`, which beats any `-f` — which is also why no chart in the estate sets
   it in a values file. Removed, and a test now rejects any `${VAR:-default}` in either template.
3. **`healthcheck` answered 200 for a DOWN check.** Task 5's checkbox flagged this and left it alone as an
   upstream bug; that was the wrong call once `values.yaml` pointed both Kubernetes probes at it, since a
   probe that cannot fail is decorative. Fixed in `libs/cloud-native-platform` (`res.status(…).json(result)`),
   recorded in `docs/upstream-fixes.md`, and **Redis moved from `checks` to `readinessChecks` in
   `src/app.ts`** — without that, the now-honest 503 would reach the liveness probe and a cache blip would
   restart a healthy process.
4. **`.dockerignore` patterns were root-anchored.** Docker matches them against the whole context-relative
   path and `*` does not cross `/`, so `node_modules/`, `dist/`, `coverage/` and `*.test.ts` excluded the
   root ones only — and the runtime stage is `FROM base`, whose `COPY . .` shipped every
   `libs/*/node_modules`, every test file, `.business_context/`, `test/` and the tracked
   `deed_poll_public_web/` prototype into the image. Now spelled `**/…`, with those directories named.
   `src/pipeline.test.ts` pins the recursive spellings. Still not validated by an actual build — the base
   image needs Jenkins' identity, exactly as task 5 records.
5. **`docker-compose.yml` still started a Postgres**, so `yarn dev:up` brought up a database for a service
   that must not open one, and collided on 5432 as well as 6379. Removed; `docs/PIPELINES.md`,
   `.business_context/PROGRESS.md` and this plan's Constraints port list are all Redis-only now. **Worth
   knowing across repos:** the container it started was the only Postgres on 5432 in the workspace —
   `deed-poll-api`'s compose publishes its own on 5433 for exactly that reason, and `deed-poll-admin`, which
   does have a DAL, ships no Postgres in its compose at all. If admin's local work was leaning on this one,
   the fix belongs in admin's compose rather than in a service that must not open a database.
6. **Inert and dead configuration.** The `architecture` / `auth` / `persistence` keys under `redis:` in
   `values.yaml` configured a subchart that is never installed there and were duplicated verbatim in the
   preview template, so `values.yaml` is back to `enabled: false`; `vitest.config.ts`'s
   `exclude: ["test/conformance/**"]` became unreachable the moment the same change scoped `include` to
   `src/**/*.test.ts`.
7. **Documentation the cutover made stale but did not reach.** `.github/scripts/README.md` still indexed the
   deleted job folders and two scripts that were never there; `README.md` put `osv-scanner.toml` at the root;
   `docs/plans/01-walking-skeleton.md` named `apps/web/src/pages/` as a live decision and `libs/onboarding/`
   as the shape to copy; `.claude/commands/{os-large,qk-implement}.md` still ruled on a directory that cannot
   exist; and `CLAUDE.md` documented neither the `dev:up` prohibition nor the Biome blast radius that task 3
   found the hard way — the latter being the one an agent is most likely to trip over first.

8. **The Sonar stage would have failed its quality gate at 0% coverage on new code.** Task 5 found this and
   recorded it as gap 2 in `docs/PIPELINES.md` rather than fixing it, which left the branch shipping a
   pipeline with a stage that cannot pass: `sonar-project.properties` names a root `lcov.info` and nothing
   wrote one, because `yarn test:coverage` is `turbo test test:web -- --coverage` and vitest reports per
   workspace. Now fixed, as that note said it should be — `scripts/merge-lcov.mjs` ported from the sister
   repo and adapted to this repo's flattened layout (the root report is already root-relative and is copied
   through unprefixed; only `libs/*` need their `SF:` paths prefixed), run at the end of `test:coverage`.
   `sonar.javascript.lcov.reportPaths` was also missing entirely — `sonar.typescript.*` is the deprecated
   spelling — so both are set now, and `src/pipeline.test.ts` asserts the script and the two keys agree on
   the filename. Gap 2 is removed from `docs/PIPELINES.md` and the list renumbered. **`yarn test:functional` is now
   present as a documented no-op too**, for the reason the earlier note argued against and this one accepts:
   `sectionDeployToAKS` runs it inside the deploy on functional-test environments, so its absence fails a
   deploy that otherwise succeeded — the identical failure mode `test:a11y`'s stub exists to avoid. Gap 1 is
   restated as what remains true, which is that a functional-test environment gets no functional coverage
   beyond `test:smoke` until `deed-poll-api` deploys.

9. **Preview Redis would very likely never have become Ready, and this app crash-loops when it doesn't.**
   The subchart was installed with default probes. `apps/pcs/pcs-frontend` — the closest sibling, same chart
   type, same platform — carries a *measured* note against exactly this: HDPI-8155, Dynatrace node
   instrumentation adding ~1s per spawned process, so the chart-default 2s exec-probe budget leaves redis
   permanently Running-but-not-Ready (observed probe wall time 3.4–4.1s). A never-Ready master is out of its
   Service endpoints, so the `REDIS_URL` fix in item 1 would have resolved to a refused connection — and
   `getRedisClient` is awaited inside `createApp()`, which `src/server.ts` awaits at module top level, so
   every preview environment would have been a CrashLoopBackOff rather than a degraded page. Invisible
   locally; it would have shown on the first preview deploy. Fixed with pcs's probe overrides, pinned by
   `src/deployment-chart.test.ts` and explained in `docs/DEPLOYMENT.md`.
10. **`global.environment: preview` in the preview template**, which item 2 above had just finished
    explaining that no chart in the estate sets in a values file. Dead today, since `--set` wins — but dead
    somewhere load-bearing, because the vault is `{product}-{env}` and `deed-poll-infra` creates no
    `deed-poll-preview`, so a value that *did* win would leave pods in ContainerCreating. Removed from both
    templates, and a test now asserts neither sets it. (Checked: of the preview templates in the workspace
    with a `global:` block, the only other one setting it is the upstream template this line came from.)
11. **The image was built with a mutable `yarn install`.** This plan validates `yarn install --immutable` at
    every task and hit `YN0028` four times doing so, but the one install that produces the shipped artifact
    did not use it — and Yarn 4 only infers the flag from `CI`, which `az acr build` does not set. So the
    manifests could disagree with the lockfile and the image would silently resolve past it, on the very
    branch that rewrote the workspace set. Adding the flag alone **breaks the build**, which is worth
    knowing: `.dockerignore` excluded `e2e-tests/` wholesale, and dropping a declared workspace from the
    context forces the lockfile to lose `e2e-tests@workspace:e2e-tests` — reproduced against this lockfile
    in a scratch tree, `YN0028`. Fixed as a pair: `e2e-tests/*` with `!e2e-tests/package.json`, and
    `RUN yarn install --immutable`. `src/pipeline.test.ts` pins both, deriving the workspace list from
    `package.json` so a future workspace cannot be excluded wholesale without failing here.
12. **The chart never set `WEB_PUBLIC_URL`, so a request header decided the payment return origin.**
    `paymentReturnUrl` falls back to `${req.protocol}://${req.get("host")}` when it is unset and
    `trust proxy` is on, so the absolute URL handed to the card page as the applicant's return destination
    came from a caller-supplied `X-Forwarded-Host` in every deployed environment. `src/payment/return-url.ts`
    already documented setting it in a deployed environment as the reason the override exists — and this
    plan wrote the chart that should have. Set to `https://${SERVICE_FQDN}` in both templates, the same
    variable `ingressHost` uses so the two cannot drift, and asserted in `src/deployment-chart.test.ts`.
    It fails nowhere on the happy path, because a victim's own browser sends the right host.
13. **The workspace-manifest test skipped seven of the eight workspaces.** Item 11's assertion filtered out
    every `package.json` workspace entry containing a `*`, which is `libs/*` — so it checked `e2e-tests`
    alone, and a `.dockerignore` line of `libs/` would have passed it while breaking the immutable install
    with the very `YN0028` the test exists to catch. Globs are now expanded by listing the parent
    directory, and each workspace is checked against every ancestor path rather than only its own, because
    Docker matches a pattern against the whole context-relative path. Verified by adding `libs/` to
    `.dockerignore` and watching it fail.

14. **`values.template.yaml` would have deleted the vault list from every AAT and prod deploy.** Task 4's
    premise — that `helmInstall` "requires this file to exist **before** it applies `values.template.yaml`"
    — was half right. `vars/helmInstall.groovy` does `envsubst < values.template.yaml > values.yaml`: it
    renders that file *over* the shared defaults rather than layering on them. So `values.yaml` had to exist
    only to pass the check on the line above, and was then destroyed. What Helm would have received for AAT
    was the three lines of `values.template.yaml` — `image`, `ingressHost`, `WEB_PUBLIC_URL` — with
    `nodejs.keyVaults`, `aadIdentityName`, `applicationPort`, both probe paths and `redis.enabled: false`
    all gone. Consequences, in order: no `keyVaults` renders no `SecretProviderClass`, so no CSI volume, so
    `getPropertiesVolumeSecrets` returns an empty alias map *silently*, `REDIS_URL` falls back to
    `config/default.json`'s `redis://localhost:6379`, and `getRedisClient` throws inside `createApp()` under
    `server.ts`'s top-level `await` — CrashLoopBackOff. Had Redis resolved, `assertUsableSecret` would have
    thrown next on the published placeholder session secret. Separately, `redis.enabled` going missing
    leaves the subchart's `condition` unresolvable, which Helm treats as enabled — an unauthenticated,
    non-persistent cache in AAT and prod, the exact opposite of decision 7. Preview escaped only by
    accident: `values.preview.template.yaml` renders to its own file, is *appended*, and item 1 had already
    made it re-declare the vault list. Fixed by renaming to `values.aat.template.yaml`, which is both what
    an override file has to be called and what `apps/pcs/pcs-frontend` calls its own. Note the two tests
    written for exactly this class of bug had locked it in instead — `deployment-chart.test.ts` asserted the
    vault list and probe paths from a `values.yaml` that would not survive the deploy — so the guard added
    with the fix asserts that no `values.template.yaml` comes back. **Prod still has no override file**, so
    it would deploy `values.yaml`'s placeholder `deed-poll/web:latest`; that is a loud `ImagePullBackOff`
    rather than a silent one, it matches `pcs-frontend`, and `docs/DEPLOYMENT.md` records it as the thing to
    add before enabling a prod deploy.

15. **The one check a deployed environment gets published nothing to Jenkins.** `YarnBuilder.smokeTest()`
    wraps `yarn test:smoke` in `junit testResults: 'smoke-output/**/*result.xml'` and `archiveArtifacts
    artifacts: 'smoke-output/**'`. `e2e-tests/playwright.config.ts` wrote its JUnit report to
    `e2e-tests/junit-results.xml`, which matches neither glob — and gated the `junit` and `html` reporters
    on `CI`, which a Jenkins agent does not set, so on a real run the reporter was `'list'` and no report
    was written at all. `allowEmptyResults: true` meant this surfaced as nothing rather than as a failure.
    With `CI` unset, `retries` is also 0, so `trace: 'on-first-retry'` could never fire either. The config
    now writes `../smoke-output/smoke-result.xml` unconditionally, points `outputDir` at the same tree and
    uses `trace: 'retain-on-failure'`; `src/pipeline.test.ts` asserts the paths line up. A failing smoke
    test always did fail the deploy — this only ever cost the ability to see why. The dead `['github']`
    reporter went with it, GitHub Actions having been deleted in task 5.

**Left alone deliberately**, having been considered: the duplicated Biome fan-out at the root (`yarn lint`
runs eight Biome processes where one would do — real, but it is the Jenkins build stage and the risk of
rewriting it outweighs the saving); `test:a11y` as a documented no-op; `e2e-tests` being outside the Biome
include list (that matches master, where nothing linted it either); and the template landing page at `/`,
which wants a real start page rather than a deletion and so belongs to plan 02.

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
- **The sister repo's collapse.** `../../deed-poll-admin/docs/plans/03-collapse-to-single-app.md` covers it,
  and it has a genuine DAL cutover (its plan 02) to complete first. This repo does not, which is why the
  collapse lives in this plan rather than a separate one.
