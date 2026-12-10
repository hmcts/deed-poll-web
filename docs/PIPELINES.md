# Pipelines

This repo builds and deploys through **Jenkins CNP** and nothing else. The GitHub Actions pipeline this
document used to describe — 24 reusable workflows under `.github/workflows/`, with their own build,
Terraform, deploy, smoke and e2e stages — was deleted in `docs/plans/jenkins-pipeline-cutover.md` task 5,
along with `infrastructure/`. Nothing under `.github/` runs CI now; `renovate.json`, `osv-scanner.toml`,
`copilot-instructions.md` and `scripts/` are all that remain there.

## The Jenkinsfile

[`Jenkinsfile_CNP`](../Jenkinsfile_CNP) is the whole of it:

```groovy
@Library("Infrastructure@2.15.0") _

def type = "nodejs"
def product = "deed-poll"
def component = "web"

withPipeline(type, product, component) {
}
```

`product` / `component` is the pair the rest of the repo is written against:

| Thing | Value | Why |
|---|---|---|
| Chart directory | `charts/deed-poll-web/` | `Helm.HELM_RESOURCES_DIR` is the literal `charts`, and `helmInstall` throws `No Helm charts directory found at charts` before it does anything else. It then requires `charts/${product}-${component}/values.yaml` |
| Image | `deed-poll/web` | `az acr build … .` builds the **root** `Dockerfile` into one image and exposes it to the values templates as `${IMAGE_NAME}` |
| Ingress host | `${SERVICE_FQDN}` | Set by the library. The team name does not appear in a hostname |
| Vault | `deed-poll-${env}` | Created by [`hmcts/deed-poll-infra`](https://github.com/hmcts/deed-poll-infra), which **must apply before this repo can deploy** — nothing enforces that ordering mechanically |

The library is pinned to 2.15.0 and validated for this service. The infra and admin repositories
manage their own pins. Version 2.15.0 also checks Node.js inside the built container against the
platform's deprecation policy; `.nvmrc` alone does not establish the runtime version. The build pin
is 24.22.2, meeting the 30 November 2026 deadline. The Node 24 container must also provide at least
24.22.2; Jenkins checks the actual version after pulling the private HMCTS base image.

**Application secrets are not injected by the pipeline.** This app reads them from a
properties volume mounted by the chart's `keyVaults:` block, so there is no `loadVaultSecrets` call. The
only callback bootstraps an empty ACR repository before the shared library asks it for tags. See
[`DEPLOYMENT.md`](DEPLOYMENT.md).

## What each stage runs

`type = "nodejs"` means the stages call `YarnBuilder`
([`cnp-jenkins-library/src/uk/gov/hmcts/contino/YarnBuilder.groovy`](https://github.com/hmcts/cnp-jenkins-library/blob/master/src/uk/gov/hmcts/contino/YarnBuilder.groovy)).

| Stage | Script | Present here |
|---|---|---|
| Build | `yarn lint` | yes |
| Test | `yarn test` | yes |
| Test | `yarn test:coverage` | yes |
| Test | `yarn test:a11y` | yes — a documented no-op, see below |
| Security | `yarn-audit-with-suppressions.sh`, written into the workspace by the library | n/a |
| Sonar | `sonar-scanner`, configured by `sonar-project.properties` | yes — coverage comes from the merged root `lcov.info`, see below |
| Smoke (after every deploy) | `yarn test:smoke` | yes — the `@smoke`-tagged Playwright subset. There is no citizen to sign in as after a deploy, so it checks health, that `/` goes to `/eligibility`, and that a journey page without a session is sent to IDAM's `/o/authorize` as `deed-poll-web` |
| Functional (functional-test environments) | `yarn test:functional` | yes — a documented no-op, for the same reason as `test:a11y`, see below |

Three things worth knowing:

- **The checkout callback bootstraps the first image repository entry.** `Infrastructure@2.4.4` calls
  `az acr repository show-tags` before it runs the first container build. Azure returns an error when the
  repository has never contained an image, and the shared library turns that into a failed checkout stage.
  The callback runs `scripts/bootstrap-image-repository.sh` inside `withAcrClient('nonprod')`. The script
  uses `/opt/jenkins/.azure-${SUBSCRIPTION_NAME}`, matching the shared library's login directory; the
  deployment environment (`aat`) is not the login alias (`nonprod`). A successful `az acr repository list`
  query must confirm absence before it imports the existing HMCTS Node 22 base image as
  `deed-poll/web:bootstrap`. Authentication, permission and network errors fail the stage with their
  diagnostics preserved, without attempting an import. Unexpected query output also fails. The normal
  pipeline still builds, tests and promotes its own commit image because `bootstrap` never matches the
  commit tag. Once any image exists, the callback is a read-only no-op.

- **None of the scripts a stage names is optional.** `YarnBuilder.test()` is `yarn("test")` then
  `runYarn("test:coverage")` then `runYarn("test:a11y")`, and `runYarn` ends with
  `if (status != 0 && !task.contains('install')) steps.error(...)`. A missing script is not skipped — yarn
  exits non-zero on `Couldn't find a script named …` and the stage fails. That is why the root
  `package.json` carries a `test:a11y` that only prints a line explaining itself: the axe-core assertions
  live inside the Playwright suite (`e2e-tests/tests/deed-poll/accessibility.ts`, called on every page of
  the journey walk), which needs browsers and a running app and so cannot run on the bare test agent. The
  script has to exist for the stage to go green. There is a second, larger a11y suite —
  `yarn test:conformance:a11y`, axe over the captured page list — and it is not wired to a stage either,
  for the same reason plus the fixture server it needs. `test:functional` is the same shape of no-op and is
  there for the same reason: `sectionDeployToAKS` runs it on functional-test environments (AAT among them),
  after the smoke test and inside the deploy, so a missing script fails a deploy that otherwise succeeded.
  The suite it will one day run is the end-to-end one, which needs `deed-poll-api`; until that deploys, the
  verification a deployed environment actually gets is `yarn test:smoke`. `src/pipeline.test.ts` asserts
  both scripts exist.

- **The smoke stage collects its report from `smoke-output/`, so that is where Playwright writes it.**
  `YarnBuilder.smokeTest()` wraps `yarn test:smoke` in `junit testResults: 'smoke-output/**/*result.xml'` and
  `archiveArtifacts artifacts: 'smoke-output/**'`, both root-relative and both permissive about finding
  nothing. The reporters were also gated on `CI`, which a Jenkins agent does not set — so the one check a
  deployed environment gets produced no JUnit file, no artifacts and, with `retries` at 0, no trace either.
  `e2e-tests/playwright.config.ts` now writes `../smoke-output/smoke-result.xml` unconditionally and points
  `outputDir` and `trace: 'retain-on-failure'` at the same tree; `src/pipeline.test.ts` asserts the paths
  still line up. A failing smoke test always failed the deploy — this is about being able to see why.

- **The Sonar stage reads one root `lcov.info`, and only the merge step produces it.** `yarn test:coverage`
  is `turbo test test:web -- --coverage`, and vitest writes a report per workspace — `coverage/lcov.info` at
  the root for `src/`, plus one per package under `libs/` whose `SF:` paths are relative to that package. So
  `sonar.{javascript,typescript}.lcov.reportPaths=lcov.info` matched nothing, Sonar scored 0% coverage on
  new code, and 0% on new code is the condition the quality gate fails on. `scripts/merge-lcov.mjs` runs at
  the end of `test:coverage`, prefixing each library's paths with its package directory so Sonar can resolve
  them from the project root. It deletes any previous `lcov.info` first, because Jenkins reuses a workspace
  and a stale report would attribute an earlier commit's coverage to this one — passing the gate on it.
  `src/pipeline.test.ts` asserts the script and the two `reportPaths` keys still name the same file.

- **The build stage does not run `yarn build`.** `YarnBuilder.build()` is `yarn lint` plus version info,
  nothing more. Type errors are caught by the image build instead, because the root `Dockerfile` runs
  `yarn install --immutable && yarn build` itself. This matters because `yarn test` runs vitest, which
  transpiles without type-checking — a tree with type errors can have a fully green test run.

  `--immutable` is spelled out rather than inferred: Yarn 4 auto-enables it from `CI`, which `az acr build`
  does not set, so without the flag a lockfile disagreeing with the manifests is silently resolved and
  rewritten and the image ships versions nothing pins. It also constrains `.dockerignore`, which is why
  `e2e-tests` is excluded by contents (`e2e-tests/*` plus `!e2e-tests/package.json`) rather than wholesale —
  it is a declared workspace, and a context missing it entirely fails the install with `YN0028`. Both halves
  are pinned by `src/pipeline.test.ts`. Root and workspace build/dependency directories are also excluded
  separately: ACR's legacy Docker builder does not match root `node_modules` with `**/node_modules`. If the
  root install enters the context, Yarn sees its copied install-state file and can leave host-created
  package links unresolved; the resulting image build then fails TypeScript module resolution despite a
  successful `yarn install --immutable`.

- **`yarn test:e2e` runs in no pipeline stage, and that is a deliberate limitation rather than an
  oversight.** The journey specs drive the in-memory `deed-poll-api` mock through its control endpoint on
  `:3200` (`e2e-tests/tests/deed-poll/mock-api.ts`), and `deed-poll-api` is not deployed — so the suite
  cannot run against a deployed environment, and the Jenkins agent has neither the mock nor a session
  store. What *can* run after a deploy is tagged `@smoke` and runs there: `e2e-tests/tests/smoke.spec.ts`
  checks the readiness and liveness probes and that the first question of the journey renders. That second
  test is the one that catches a pod that is up but unusable — it needs Redis, the properties volume and
  the built asset manifest, none of which a probe touches. Until `deed-poll-api` deploys, the full suite
  runs locally and in review only.

## Running the same checks locally

```bash
yarn lint         # what the build stage runs
yarn test         # the test stage runs all three of these, and fails on any of them
yarn test:coverage
yarn test:a11y
yarn build        # not run by the build stage, but run inside every image build
```

`yarn test:e2e` and `yarn test:smoke` need a running app and its dependencies. Do **not** use
`yarn dev:up` in the devcontainer — it runs `docker compose up -d`, which collides with the sister repo's
Redis on 6379. (The compose file no longer starts a Postgres — this service has no database, so it went
with `apps/postgres`.) Start the pieces by hand instead:

```bash
yarn build:web:dev
yarn mock:api &
REDIS_URL=redis://127.0.0.1:6379 VITE_MIDDLEWARE=false tsx src/server.ts &
TEST_URL=http://localhost:3000 yarn test:e2e
```

`REDIS_URL` is spelled as an IPv4 literal on purpose: in the devcontainer `localhost` resolves to `::1`
first, and Docker publishes IPv4 only. Setting `TEST_URL` also makes Playwright skip its own `webServer`,
which would otherwise run `yarn dev:nowatch` and so `yarn dev:up`. If compose cannot start (the
`deed-poll-redis` container already exists outside it), `dev:nowatch` carries on and still starts the mock api; before this
it was skipped without a word, and every e2e test then failed with `fetch failed`.

**Run locally with no cloud credentials.** Outside production the app reads the vault named in the chart whenever `az`
is logged in (`getPropertiesVolumeSecrets`), which injects the real `S2S_SECRET` but not `S2S_URL` or `S2S_MICROSERVICE`,
and startup then fails with "must be set together". Point `az` at an empty directory for a local run:
`AZURE_CONFIG_DIR=$(mktemp -d) yarn test:e2e`. A deployed pod is unaffected: production reads only the mounted secrets.

## Gaps before a green deploy

Inside this repo:

1. **`yarn test:functional` runs nothing.** The script exists, so the stage passes, but a functional-test
   environment gets no functional coverage beyond `test:smoke` — the suite it will run needs
   `deed-poll-api`, and lands with it. This is a coverage gap now rather than a failing stage.
2. **The `redis` subchart resolves through a redirect rather than directly.**
   `charts/deed-poll-web/Chart.yaml` points at `https://charts.bitnami.com/bitnami` at `27.0.18`;
   `pcs-frontend` has moved to `oci://registry-1.docker.io/bitnamicharts` at `28.0.12`. This is **not** a
   deploy blocker — measured: the HTTP index 302s to `repo.broadcom.com`, whose `index.yaml` still lists
   `27.0.18`, and `helm pull` fetches it from `registry-1.docker.io/bitnamicharts`. So the gap is one of
   directness, not availability: the resolution depends on a redirect Broadcom controls. Carried verbatim
   per decision 7 of the cutover plan rather than bumped blind; moving to the OCI repository is a one-line
   change when something wants it.
3. **The image and build tooling use Node 24.** `Dockerfile` builds and runs from
   `hmctsprod.azurecr.io/base/node:24-alpine`, matching the major version in `.nvmrc` and `@types/node`.
   The base tag is maintained by HMCTS; Jenkins must verify it is available and that its actual runtime
   meets the platform minimum of 24.22.2. Local validation cannot pull this private image without registry
   credentials.

Outside this repo:

4. ~~**A `cnp-jenkins-config` entry for `hmcts/deed-poll-web`**~~ — ✅ **done 2026-09-14**, one PR covering
   all four repos, and proved by master having built on 17 September. The `deed-poll` namespace is done too;
   **a HelmRelease in `cnp-flux-config` is still outstanding**, and deed-poll has none for any component.
5. **`hmcts/deed-poll-infra` must apply first, and it has work waiting.** The vault, App Insights and Redis
   are all created there, `web-session-secret` is generated there rather than supplied by anyone, and
   `web-s2s-secret` is **copied** there from the platform's `s2s-{env}` vault by `s2s.tf` —
   [`deed-poll-infra#18`](https://github.com/hmcts/deed-poll-infra/pull/18), open. Since 2026-09-21 the chart
   names that secret, and `getPropertiesVolumeSecrets` fails **silently** on a name the vault does not hold,
   so `S2S_SECRET` would simply arrive unset. **Sequence #18's apply before the next deploy.**
6. **A deploy now fails fast on unusable configuration, which changes what a red deploy means.**
   `src/deployed-configuration.ts` refuses to start the pod in a deployed environment when the API URL, S2S
   or `WEB_PUBLIC_URL` are wrong or missing — so the first symptom of a missing vault secret or an
   unmerged S2S registration is a pod that will not boot, and the message names every fault at once. Read the
   pod log before suspecting the pipeline.
7. **`deed-poll-api` is not deployed, and `deed_poll_web` is not yet a registered S2S identity.** Neither is
   fixable here. Readiness does not depend on the API — the only readiness check is Redis — so a deploy comes
   up healthy, but the journey cannot be completed past submission. Two specifics:
   `DEED_POLL_API_URL`'s `.internal` name needs
   [`azure-platform-terraform#3161`](https://github.com/hmcts/azure-platform-terraform/pull/3161), and
   `S2S_MICROSERVICE: deed_poll_web` is inert until
   [`service-auth-provider-app#1140`](https://github.com/hmcts/service-auth-provider-app/pull/1140) merges —
   until then leasing fails and every API call answers `auth`.
8. **`PAYMENT_REDIRECT_ORIGINS` is set in AAT and preview only**, to GOV.UK Pay's
   `https://card.payments.service.gov.uk` (2026-12-10), so a production pod permits no payment hand-over at
   all. See "The card page origin" in `docs/external-dependencies.md`, and its note on why this is a payment-only failure
   rather than a startup one.

## No `Jenkinsfile_nightly`

Deliberate. A nightly is a separate pipeline with its own security, cross-browser and full-functional
stages; adding one that has never run would land a second untested thing at the same time. `pcs-api` and
`pt-frontend` both carry one and are the models when it is wanted.

## What deleting the GitHub Actions workflows fixed

The `Main` workflow was **red on master**, and the same three jobs failed on every Renovate PR:

- `osv-scanner` invoked with a `-fail-on-severity` flag it no longer accepts;
- Terraform Apply failing on Azure credentials **deliberately withdrawn** when the programme moved to
  Jenkins;
- lint failing with a `PrismaConfigEnvError` — it could not resolve the database-URL environment variable
  while loading the template's Prisma package. Fixed earlier in the cutover by deleting that package.

The first two stopped existing with the workflows. `.github/workflows/workflow.release.yml` went with them,
which leaves `release-please-config.json` and `.release-please-manifest.json` at the root with nothing
reading them; they are left in place rather than deleted, because release automation is a separate decision
from this cutover.

## References

- [`DEPLOYMENT.md`](DEPLOYMENT.md) — the chart, the vault and the secrets
- [`docs/plans/jenkins-pipeline-cutover.md`](plans/jenkins-pipeline-cutover.md) — why the repo looks like this
- [`docs/external-dependencies.md`](external-dependencies.md) — what is still owed from outside
- [`hmcts/cnp-jenkins-library`](https://github.com/hmcts/cnp-jenkins-library)


## Production audit maintenance (2026-11-25)

The production audit currently has four explicitly recorded deprecation notices in
`yarn-audit-known-issues`: `@opentelemetry/propagator-jaeger`,
`@opentelemetry/sdk-trace-base`, `@opentelemetry/sdk-trace-node`, and
`@opentelemetry/sdk-trace-web`. These are inherited through the Azure/Application
Insights dependency tree. They are package deprecations, not security advisories. The current Azure packages still depend on
these APIs, so replacing their trace SDKs independently is not a safe migration.

The root resolution for `tar` pins 8.1.5. `tar` is reached only through `node-gyp` 11 and `cacache` 19 under
development tools (sass, chokidar, tsx, vite), which request `^7`, but every `tar` advisory published since
2026-12-01 is fixed only in `tar` 8. `tar` 8 changed `tar.extract()` without a `file` to return a promise rather
than a stream, which breaks `node-gyp` 11's header download, so `.yarn/patches/node-gyp-npm-11.4.2-*.patch`
backports node-gyp 13.2.0's own fix (it passes the download to `tar.extract` as `input`). `cacache` 19 lists
`tar` but never loads it. This replaces the exact-ID `tar` exceptions previously held in `.yarnrc.yml`.
Remove the patch and the resolution once the `node-gyp` that Yarn installs accepts `tar` 8 itself (13.2.0 or later).

Review these entries whenever Application Insights or Azure telemetry is updated,
and remove them when the upstream dependency tree stops producing the notices.
Do not regenerate this file from the entire audit output: that could also accept
new security advisories. The Jenkins wrapper compares the recorded findings and
continues to reject unrecorded findings.

The root resolution for `@opentelemetry/instrumentation-http` pins 0.222.0 to fix
GHSA-3v2p-hm54-8qcq while Azure Monitor 1.21.0 requests the older ^0.221.0 range.
Remove this override when Azure's supported range includes a patched version.
The existing global glob resolution is updated together with the direct dependency
to 14.0.6, which also brings patched minimatch.
