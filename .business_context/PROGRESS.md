# deed-poll-web progress — handover

> ## ⚠️ This file is stale, and one of its premises has been withdrawn
>
> **Read [`docs/ccd-decision-and-fees-and-pay-handover.md`](../docs/ccd-decision-and-fees-and-pay-handover.md)
> first (written 2026-09-22).** On that date Steve withdrew the "CCD is expected of this service"
> expectation, which was the only thing keeping CCD in the design. That note also carries the Fees & Pay
> findings, the synthetic `ccd_case_number` derivation, and the Azure Blob / antivirus position.
>
> Everything below dates from **2026-09-09** and is kept for its **traps and decisions**, which are still
> good. Its *state* is not: master is pushed and many commits past it, plan 01 and the Jenkins cutover are
> long done, and the live work is `docs/plans/fees-and-pay-2-web-cutover.md`. The "Pick up here" list is
> spent — use the plan's checkboxes for current state.

Last updated: **2026-09-09**. Plans: [`docs/plans/01-walking-skeleton.md`](../docs/plans/01-walking-skeleton.md)
and [`docs/plans/jenkins-pipeline-cutover.md`](../docs/plans/jenkins-pipeline-cutover.md).
External blockers: [`docs/external-dependencies.md`](../docs/external-dependencies.md).

Productionising the `deed_poll_public_web` NestJS prototype as an Express 5 + Nunjucks app, originally on
`hmcts/expressjs-monorepo-template`. Sister repo to `deed-poll-admin` (caseworker back-office), which
is further along and is the precedent for anything not decided here.

**Plan 01 is complete. The Jenkins pipeline cutover is complete.** `lint`, `build`, `test` and
`install --immutable` all pass. Nothing has been pushed.

## This repo now deploys via Jenkins, and owns no Terraform

Done 2026-09-08/09 by `docs/plans/jenkins-pipeline-cutover.md`. The five things a reader most needs to
know:

1. **One deployable application, not four.** The template's `apps/api`, `apps/crons` and `apps/postgres`
   were deleted — nothing consumed them, one was a `console.log`, one had **no source files at all**, and
   all three were deploying to AKS. `apps/web` flattened to the repo root, so the app is `src/` and the
   root `package.json` is the app's. `libs/` stays a workspace. The template's `onboarding` demo lib and
   its Prisma client lib are gone too, and with them the last ORM in the repo.
2. **Jenkins CNP only.** `Jenkinsfile_CNP` declares `nodejs` / `deed-poll` / `web` against
   `@Library("Infrastructure@2.4.4")` — the same pin as `deed-poll-infra` and `deed-poll-admin`, so the
   product's three pipelines move together. Its body is empty deliberately. `.github/workflows/` (45
   files) and `infrastructure/` (9 files) were deleted in full; `renovate.json`, `osv-scanner.toml`,
   `copilot-instructions.md` and `.github/scripts/` were kept. There is **no `Jenkinsfile_nightly`**, also
   deliberately.
3. **One chart at `charts/deed-poll-web/`, and the directory name is not a preference.**
   `Helm.HELM_RESOURCES_DIR` is the literal `charts`, and `helmInstall` throws
   `No Helm charts directory found at charts` before doing anything else; it then requires
   `charts/${product}-${component}/values.yaml`, which the old `helm/deed-poll-web/` did not have at all.
   The umbrella collapsed to a single `nodejs` chart, the per-app image variables the deleted GitHub
   Actions build job used to set became the one `${IMAGE_NAME}` that `helmInstall` actually exports, and the
   ingress host became `${SERVICE_FQDN}` — so the team name no longer appears in a hostname.
4. **This repo owns no Terraform.** The resource group, Key Vault, App Insights and Redis all live in
   `hmcts/deed-poll-infra`, **which must apply before this repo can deploy** — nothing enforces that
   ordering mechanically. The vault list is exactly three secrets, named there and not renameable here:
   `app-insights-connection-string` → `APPLICATION_INSIGHTS_CONNECTION_STRING`, `redis-url` → `REDIS_URL`,
   and `web-session-secret` → `SESSION_SECRET`. `web-session-secret` is deliberately **not** the sister
   repo's `admin-session-secret`: two frontends sharing a signing key would make a cookie forged against
   the caseworker service portable to the public one. The database secret came out entirely — this service
   has no database, and the chart fails on a secret that is not in the vault.
5. **The `postgresql` subchart was removed rather than left `enabled: false`**, so there is no toggle for a
   later reader to wonder about. The **`redis` subchart stays**, and its preview wiring is the answer to
   blocker 4 in `../deed-poll-admin/docs/PIPELINES.md`: `enabled: false` in `values.yaml`, `enabled: true`
   with `architecture: standalone`, no auth, no persistence and `replicaCount: 0` in
   `values.preview.template.yaml`, wired to `REDIS_URL: "redis://{{ .Release.Name }}-redis-master:6379"`
   so a PR's sessions cannot touch a shared cache. **Point whoever picks up admin's blocker at that block
   rather than letting them re-derive it.**

Test-count arithmetic through the cutover, so a later reader can tell a deliberate deletion from a
regression. Any drop beyond this is a regression:

| After | Unit tests | Change |
|---|---|---|
| baseline | 1,255 | — |
| task 1 | 1,207 | deleted `@hmcts/api` 38, `@hmcts/crons` 10 |
| task 2 | 1,103 | deleted `libs/onboarding` 72, the onboarding page tests 32 |
| task 3 | 1,103 | a pure move |
| task 4 | 1,109 | **added** 6 — `src/deployment-chart.test.ts` |
| task 5 | 1,119 | **added** 10 — `src/pipeline.test.ts` |

E2E: 23 at baseline, 19 after task 2 deleted the onboarding spec (**4 tests, not the 5 first recorded** —
one `describe` and four `test(` declarations, and `playwright.config.ts` declares a single `chromium`
project), then 21 after task 5 added the two smoke tests. `test:conformance:spec` stayed 13/13 throughout,
which is the number that proves the harness was not disturbed.

Two tests exist purely because this part of the repo fails on a pipeline run rather than locally:
`src/deployment-chart.test.ts` pins the vault list, the aliases, the probe paths and `${IMAGE_NAME}` /
`${SERVICE_FQDN}` — because `getPropertiesVolumeSecrets` swallows a chart it cannot find and every secret
then silently arrives under its Key Vault name instead of its alias. `src/pipeline.test.ts` pins the
library version, the `nodejs`/`deed-poll`/`web` triple, and that `charts/` and `config/` survive
`.dockerignore`.

**Renovate was hardened while `.github/` was open:** a rule that never automerges a major (a breaking
major could previously merge itself), and `@types/node` bounded at `<25` to match `.nvmrc`. Two managers
were also silently dead and are fixed: the Node-version `regexManager` matched
`^\.github/workflows/.*\.ya?ml$`, a directory that no longer exists, and the Dockerfile manager matched
`FROM node:` while this repo's base is `hmctsprod.azurecr.io/base/node:22-alpine` — which is why the base
is still on 22 while `.nvmrc` says 24.

## Pick up here

**Plan 01 is complete, and so is the Jenkins cutover.** Two things are outstanding:

1. **Write plan 02** — breadth: the minor, legal-representative and on-behalf journeys. Everything failing
   in parity and improvements now belongs to it.
2. **The external steps in the cutover's wake**, none of which are code in this repo: a
   `cnp-jenkins-config` entry for `hmcts/deed-poll-web` (unblocked now that `Jenkinsfile_CNP` exists),
   `hmcts/deed-poll-infra` applying at least once, and the `deed-poll` namespace and HelmRelease in
   `cnp-flux-config`. `docs/PIPELINES.md` lists the in-repo gaps too — `yarn test:functional` exists but
   runs nothing until `deed-poll-api` deploys, and the `redis` subchart still points at the retired
   Bitnami index.

1. ~~**Run the a11y suite.**~~ **Done 2026-09-07: 14 passed, 1 skipped, zero WCAG 2.2 AA violations.**
   The 11 remaining are 404s on pages the three deferred journeys own, so **26/26 was never reachable in
   plan 01** — the same shape as parity, and the old target was optimistic about scope rather than about
   accessibility. Every page this plan built is clean. The `CHROMIUM_PATH` note below was also wrong
   about *where* the stale path was; corrected.
2. ~~**Record the `/ajnationalityact` divergence.**~~ **Done.** `map.js` now resolves it to `null` with
   the reason, so it reports as a documented non-port instead of five silent failures. Note the premise
   was slightly off: the page is not "built differently", it is **not served at all**, which
   `page-registry.ts` already said and `map.js` did not. NAT-1 forbids asking an applicant to pick an Act
   section unaided, so serving it would fail the criterion.
3. ~~**Close the four in-scope improvement criteria.**~~ **Done — all four.** See
   ["What closing the four took"](#what-closing-the-four-took) below; NAT-5 was not what it looked like.
4. ~~**Resume plan 01's review phases.**~~ **Done 2026-09-07**, 3h33m, six internal rounds plus an
   external pass, seven commits. **It did not OOM** — stopping the api dashboard and the Gradle daemon
   first freed 4GB, and 13.9GB was enough.
5. **Write plan 02** — breadth: the minor, legal-representative and on-behalf journeys. The only
   outstanding item. Everything failing in parity and improvements now belongs to it.

### What closing the four took

- **D3** turned out to be *caused* by fixing item 2: `load()` refuses a documented non-port, so the test
  never reached its own branch saying a derived section resolves D3 by construction. It checks `isPorted`
  first now.
- **D5** was recorded in the code as deferred to plan 03. That does not survive it having **passed in the
  prototype** — leaving it out makes the rebuild worse than the thing it replaces. `/ajnationality` now
  offers "None of these", routed to `/cannot-use-this-service`, the same outcome an out-of-scope place of
  birth already reached.
- **D7** was one list item that opened in the third person and closed in the second, in one sentence.
- **NAT-5 was not a missing feature.** Provenance was already recorded — but from a vocabulary containing
  `undetermined`, which is not one of the five agreed terms. `minor-journey-nationality-redesign.md` fixes
  them as `derived | derived-confirmed | applicant-asserted | caseworker-determined | awaiting-caseworker`.
  Renamed to `awaiting-caseworker` and the type widened to the full list, in four places that each carried
  their own copy of it: the `Provenance` type, the zod wire schema, the client type and **`openapi.yaml`**.
  A caseworker service reads these strings, so a term outside the vocabulary is unreadable to it.
- Measuring NAT-5 at all needed **`GET /__conformance/case`**, since provenance is server state no page
  renders. It 404s when `NODE_ENV=production`, and returns only the citizenship record and nationality
  subject — never `state.answers`, which is applicant PII. It never writes: where no record exists it
  reports what the current answers would derive, with `recorded: false`, because creating the record is
  `/citizenshipsection`'s job (NAT-2) and moving it would let an application acquire a section nobody saw.

## Where the code is

| | |
|---|---|
| Branches | `walking-skeleton` (plan 01), then `jenkins-pipeline-cutover` (the cutover), both ahead of `master` |
| `master` tip | `103d4e7` — scaffold, prototype, spec, harness, plan, Copilot hook |
| Working tree | Clean |
| Pushed | **No. Every commit on both branches is local only.** Decide whether to push and open PRs, or squash the scaffolding onto `master` first |

Layout **after the flatten** — there is no `apps/` directory: journey pages in `src/pages/(journey)` with
`(payment)`, `(errors)` and `(components)` groups; supporting code in
`src/{api,journey,payment,security,submission}`; `config/` for the `config` package's layers; the API
contract and its mock in `libs/deed-poll-api-client`; the journey engine in `libs/deed-poll-journey`; e2e
specs in `e2e-tests/tests/deed-poll` plus `e2e-tests/tests/smoke.spec.ts`; the chart in
`charts/deed-poll-web`.

## Conformance, measured 2026-09-05 against the running app

**Re-measured 2026-09-07** against the running build. Previous figures in brackets.

| Suite | Score | Reading |
|---|---|---|
| SPEC GUARD | **13/13** | Spec parsers healthy; the port of the harness is sound |
| PARITY | **64/136** (60/138) | Expected. The gap is the deferred journeys; `/ajnationalityact` is now a documented non-port rather than five failures |
| INTEGRITY | **29/29, 0 failures** (30/30) | Full pass. The strongest signal here |
| IMPROVEMENTS | **19/29** (12/29) | The four in-scope criteria are closed. All 10 remaining are minor-journey or the two inherited from the prototype |
| A11Y | **14 passed, 1 skipped, 0 violations** (not run) | Zero WCAG 2.2 AA violations on every page plan 01 built. The 11 not passing are 404s belonging to the deferred journeys, not accessibility faults |

**Parity 43% is not a shortfall against plan 01.** All 78 failures grouped by page: 58 minor journey,
6 `/legalrepresentative`, 4 `/consentlettertolodgeonbehalfofanadult`, 4 routing edges into those
journeys, 5 the intentional `/ajnationalityact` divergence — and **1** genuine in-scope failure on
`/check-answers`. Plan 01 built one journey of four on purpose and said parity for the others would stay
red until plan 02.

**Integrity 30/30 is the number to care about.** It is the suite that asks whether required fields
actually reject empty posts, whether upload limits are enforced server-side rather than by an `accept`
attribute, and whether an application can submit with no citizenship section. Those invariants hold.

**Never average parity and improvements.** A build can score 100% parity and 0% improvements, which
would mean it faithfully cloned all twelve known defects. See `docs/conformance.md`.

## Known gaps that are in scope

| Item | Note |
|---|---|
| `/check-answers` | 1 parity test failing — the only in-scope parity failure |
| **NAT-5** provenance recorded from the fixed vocabulary | Passed in the prototype, fails here. Server state, not copy. Fix first |
| **D3** Act sections in a defensible order | Passed in the prototype |
| **D5** nationality offers a route for "none of these" | Passed in the prototype |
| **D7** adult supporting-documents copy is person-consistent | Passed in the prototype |
| D9, NAT-4 | **Inherited** — already failing in the prototype per `deed_poll_public_web/PHASE5-STATUS.md`. Not regressions |
| ~~The app still depends on the template's Prisma package~~ | **Closed by the cutover.** Nothing imported it; the package, the dependency, the path mappings and the `db:*` scripts are all gone |

## Decisions taken — do not relitigate

1. **Persistence goes through `deed-poll-api`.** No database and no Prisma schema in this repo. The
   prototype's direct-Prisma writes were recorded as debt requiring re-architecture.
2. **Contract-first.** `libs/deed-poll-api-client/openapi.yaml` is the consumer's view, with an
   in-memory mock implementing it and a contract test that fails if the two drift. `deed-poll-api`
   (`hmcts/deed-poll-api`) was still an empty repo on 2026-09-04 and is being written separately —
   the contract needs agreeing with whoever owns it, and should move there once it has content.
3. **The citizen is anonymous**, matching the captured service. No login. Keep the state boundary clean
   enough that IDAM citizen login can be added later without reworking the journey.
4. **`deed-poll-api` owns Fees & Pay** — it creates the service request, holds payment state, and is the
   registered `call_back_url`. No S2S credentials, GOV.UK Pay keys or Service Bus consumer in this repo.
5. **`ccd_case_number` is a synthetic 16-digit reference generated by the API**, internal to it, never
   surfaced here. It must be stable per application, not per payment attempt, or retries orphan service
   requests. Still needs confirming with Fees & Pay.
6. **Template-idiomatic pages**: one thin file per route delegating to the journey engine, with field
   definitions, validation and branching as data in the lib.
7. **Welsh is not a later phase** — every page carries `en` and `cy` from creation, per
   `.claude/rules/frontend.md`. Machine-drafted; review is a separate exercise.
8. **The legal citizenship mapping is not validated.** The harness asserts structure only — that a
   section is derived, shown and recorded — never that a date and place yield the legally correct
   section. Do not encode the legal rules before sign-off.

## Traps found this session

- **The devcontainer forwards no ports.** `forwardPorts: []` and `onAutoForward: ignore`, so a server
  inside the container looks dead at `localhost:<port>` on the Mac. `--network=host` does **not** help:
  on Docker Desktop that is the Linux VM, not macOS. Fix at runtime via VS Code's Ports panel, or bind
  wider (`ralphex --serve --host 0.0.0.0`). Costs hours if you assume the process failed.
- **ralphex's first review phase OOM-killed the run** on 2026-09-04 at 02:02, after the task phase had
  finished. Phase 2 launches **five review agents in parallel**; that plus ralphex plus a Claude session
  exhausted the Docker VM's memory and all 1 GiB of swap. Tasks were unaffected because they run one at
  a time. Raise Docker memory, and do not run ralphex nested inside a Claude session.
- **`init.sh` renames file contents but not directories.** It rewrote every workflow to point at
  `helm/deed-poll-web` while the directory was still `helm/expressjs-monorepo-template`. Helm publish and
  deploy would both have failed. Fixed at the time, and moot here now the workflows are gone and the chart
  is at `charts/deed-poll-web`; it will recur on the next template-based repo.
- **The template's chart directory cannot deploy through Jenkins at all**, and this is the trap most worth
  carrying forward. `helm/<name>/` is not where `cnp-jenkins-library` looks — `Helm.HELM_RESOURCES_DIR` is
  the literal `charts` — and the template's chart had no `values.yaml`, which `helmInstall` requires before
  it applies anything. Both were found by the sister repo hitting them, not by reading the library.
- **`init.sh` also seds your documentation.** It rewrote `hmcts/expressjs-monorepo-template` inside
  `docs/plans/01-walking-skeleton.md`, in one place inverting an instruction to upstream template fixes.
  Run it before writing docs, or diff them afterwards.
- ~~**`docs/conformance.md` documents a `CHROMIUM_PATH` that does not exist here.**~~ **Fixed 2026-09-07,
  and it was not in `docs/conformance.md`** — that file is correct and always was. The stale
  `chromium-1217` / `/.jbdevcontainer` reference was a comment in `playwright.conformance.config.ts`,
  inherited from the prototype's JetBrains container. This container has `chromium-1228` and
  `chromium-1234` under `~/.cache/ms-playwright/` and needs no override. Worth noting how the note went
  wrong: it named the file someone would reasonably look in, not the file the string was in.
- **The a11y suite defaults to fixture mode**, `:3100`, which measures the *captured* service. To measure
  this build, set `HARNESS_BASE_URL=http://localhost:3000` — otherwise you get the baseline and think you
  measured the rebuild.
- **Do not run `yarn dev`, `dev:up` or `dev:nowatch` in this devcontainer.** All three run
  `docker compose up -d`, and this repo's compose collides with the sister repo's Redis on 6379. Start
  the pieces directly instead — see Running things below. Redis is already served by `deed-poll-admin`'s
  compose, which is what `config/default.json` expects.
- **`dev:nowatch` does not watch.** After changing anything the app serves, rebuild and restart it or you
  will measure the previous build and conclude your fix did nothing.
- **Redis comes from the sister repo.** `deed-poll-admin`'s compose already serves Redis on
  `localhost:6379`, which is exactly what `config/default.json` wants, so `docker compose up`
  is unnecessary here — and this repo's own compose (Redis only, since the cutover) would collide on 6379.
- **Spell `REDIS_URL` as an IPv4 literal in this container**: `redis://127.0.0.1:6379`. `localhost`
  resolves to `::1` first here and Docker publishes IPv4 only, so the app looks like it cannot reach a
  Redis that is running.
- **Biome lints the whole repo now that the app is at the root**, and `.claude/settings.json` runs
  `yarn lint:fix` on every edit as a `PostToolUse` hook. Before the cutover added negations to
  `biome.json`'s `files.includes`, the first edit of the flatten rewrote **57 files of
  `.business_context/MoJ_forms/*.html`** — the captured spec every parity and a11y score is measured
  against — plus `deed_poll_public_web/`, `.devcontainer/` and `templates/`: 2,367 insertions and 3,038
  deletions of pure churn, all reverted. `.business_context`, `docs`, `e2e-tests`, `charts`, `test`,
  `templates` and `deed_poll_public_web` are all negated now. **Check `git status` after your first edit
  in a new session anyway** — the damage is silent and the diff is large enough to scroll past.
- **`yarn test` passes on code `yarn build` rejects**, because vitest transpiles without type-checking.
  Run all three before believing anything is done. This is why they are all three of plan 01's
  validation commands.

## Running things

Corepack reaches `repo.yarnpkg.com` intermittently in this container; when it times out, sideload Yarn
rather than fighting it. Prefix with `YARN_ENABLE_SCRIPTS=true` when a package build script must run.

```bash
# the app, by hand — do NOT use `yarn dev`/`dev:nowatch`, they run docker compose
yarn build:web:dev                                # build the assets
yarn mock:api &                                   # contract mock on :3200
REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false tsx src/server.ts &   # web on :3000

# e2e. TEST_URL makes Playwright skip its own webServer, which would run yarn dev:nowatch
TEST_URL=http://localhost:3000 yarn test:e2e      # 21 tests
TEST_URL=http://localhost:3000 yarn test:smoke    # the 2 @smoke tests the pipeline runs

# conformance, with the app on :3000
yarn test:conformance          # full report; writes test/conformance/last-run.json
yarn test:conformance:spec     # 13/13 with no server running
yarn test:conformance:a11y     # needs playwright + a browser

# ralphex — from your own terminal, with the dashboard port forwarded
ralphex -r docs/plans/01-walking-skeleton.md      # review-only; tasks are all done
```

Phase-3 external review runs through the **GitHub Copilot CLI**, not codex (no Codex licence). The hook
is `.ralphex/copilot-review.sh`, wired in `.ralphex/config`; it denies `write` and `shell(git push)` so
the reviewer reports and Claude fixes. It has never run inside a real ralphex loop — the OOM kill landed
before phase 3 — but it was verified standalone, and on that single trial it found a genuine bug in the
prototype's country matching (`.includes()` where the neighbouring checks use `===`, so `'ukraine'`
matched `'uk'`). That fix is recorded in plan 01 Task 5.
