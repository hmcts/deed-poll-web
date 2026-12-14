# Deployment

What gets deployed, what it reads, and how to work out why a pod is unhealthy. The pipeline that does the
deploying is [`PIPELINES.md`](PIPELINES.md) — this page is the chart and the runtime.

**Nothing has been deployed yet.** Two things must happen first, both outside this repo: a
`cnp-jenkins-config` entry for `hmcts/deed-poll-web`, and `hmcts/deed-poll-infra` applying at least once
to create the vault. Nothing enforces that ordering mechanically. `PIPELINES.md` tracks the full list of
gaps.

## What is deployed

One application. One image, one chart, one `Jenkinsfile_CNP` component:

| | |
|---|---|
| Product / component | `deed-poll` / `web` |
| Image | `hmctsprod.azurecr.io/deed-poll/web` — the **root** `Dockerfile`, built by `az acr build … .` |
| Chart | [`charts/deed-poll-web/`](../charts/deed-poll-web) |
| Base chart | HMCTS `nodejs` 3.3.1, from `oci://hmctsprod.azurecr.io/helm` |
| Port | 3000 |
| Namespace | `deed-poll` |
| Ingress host | `${SERVICE_FQDN}`, set by the pipeline. The team name does not appear in a hostname |
| Vault | `deed-poll-${env}`, created by [`hmcts/deed-poll-infra`](https://github.com/hmcts/deed-poll-infra) |
| Managed identity | `deed-poll-{env}-mi`, federated to `system:serviceaccount:deed-poll:deed-poll` |

The template arrived with an umbrella chart over four subcharts (`web`, `api`, `crons`, `postgres`) plus a
`postgresql` dependency. All of that is gone: the three template apps were deleted, the `web` subchart is
inlined, and `postgresql` was removed rather than left `enabled: false`, because a service with no database
has nothing to put in one. See [`plans/jenkins-pipeline-cutover.md`](plans/jenkins-pipeline-cutover.md).

**The chart directory name is not a preference.** `Helm.HELM_RESOURCES_DIR` in `cnp-jenkins-library` is the
literal `charts`, and `helmInstall` throws `No Helm charts directory found at charts` before it does
anything else. It then requires `charts/${product}-${component}/values.yaml` to exist before it applies any
template.

## The chart files

```
charts/deed-poll-web/
├── Chart.yaml                    # nodejs + redis. No `file://` dependencies
├── values.yaml                   # defaults every environment shares, including the vault list
├── values.aat.template.yaml      # AAT: ${IMAGE_NAME}, ${SERVICE_FQDN}
└── values.preview.template.yaml  # per-PR: the same two, plus the ephemeral redis
```

Both overrides are named for their environment on purpose. `helmInstall` does
`envsubst < values.template.yaml > values.yaml` — a file called `values.template.yaml` is rendered *over*
the shared defaults rather than appended to them, which would drop the vault list, both workload-identity
switches, `applicationPort`, both probe paths and `redis.enabled: false` from every non-preview deploy.
Each `values.${environment}.template.yaml` renders to its own `values.${environment}.yaml` and is appended
after `values.yaml`. Prod has no override file yet, so it would deploy `values.yaml`'s placeholder
`deed-poll/web:latest`; add `values.prod.template.yaml` before enabling a prod deploy.

`values.yaml` has to exist for `helmInstall` to run at all, so it carries everything shared: the port, the
identity, the image default, the two probe paths and the four secrets. The two templates carry only what
the pipeline substitutes, under a `# Don't modify below here` marker.

The pod uses Azure workload identity rather than the retired AAD Pod Identity path. `useWorkloadIdentity`
adds the workload-identity label and `saEnabled` selects the namespace-named `deed-poll` service account.
The federated credential and service-account annotation are managed by
[`hmcts/cnp-flux-config#47543`](https://github.com/hmcts/cnp-flux-config/pull/47543); the chart and Flux
changes are both required before the Key Vault CSI mount can authenticate.

### The `redis` subchart, and why it is only in preview

Sessions live in Redis (the sign-in and the open draft's id; the answers are in `deed-poll-api`), so an environment without one cannot serve a page. AAT and prod read the
Terraform-managed cache in `deed-poll-infra` through the `redis-url` secret. A **preview** environment gets
an ephemeral bitnami `redis` of its own instead — `enabled: false` in `values.yaml`, `enabled: true` with
`architecture: standalone`, no auth, no persistence and `replicaCount: 0` in
`values.preview.template.yaml`, wired up by overriding the environment variable:

```yaml
nodejs:
  environment:
    REDIS_URL: "redis://{{ .Release.Name }}-redis-master:6379"
```

That override is the point: without it a PR's sessions would be read from and written to a shared cache.
`{{ .Release.Name }}` is `deed-poll-web-pr-<n>`, which is what bitnami names its master service after. The
image comes from the `hmctsprod.azurecr.io/imported/bitnami/redis` mirror, which bitnami's chart treats as
an unrecognised registry and refuses without `global.security.allowInsecureImages: true`.

The master also carries a widened probe budget, and that one is not tidiness. `apps/pcs/pcs-frontend`
measured it on this platform under HDPI-8155: Dynatrace node instrumentation adds ~1s per spawned process,
so the chart-default 2s exec-probe timeout leaves redis permanently Running-but-not-Ready (measured wall
time 3.4–4.1s). A never-Ready master is excluded from its Service endpoints, `REDIS_URL` above then refuses
connections, and this app does not degrade when that happens — `getRedisClient` is awaited inside
`createApp()`, which `src/server.ts` awaits at module top level, so the web pod crash-loops instead of
serving anything. Hence `readinessProbe.timeoutSeconds: 10` / `periodSeconds: 10` and
`livenessProbe.timeoutSeconds: 10`, pinned by `src/deployment-chart.test.ts`.

`global.environment` is set in **neither** values file. `helmInstall` passes it with `--set`, which beats
any `-f`, so a value here is dead — but dead somewhere load-bearing, since the vault name is
`{product}-{env}` and `deed-poll-infra` never creates a `deed-poll-preview`.

**Known risk, carried deliberately:** the dependency still points at `https://charts.bitnami.com/bitnami`
at `27.0.18`. Bitnami relocated much of that index to `bitnamilegacy` during 2025, and `pcs-frontend` has
moved to `oci://registry-1.docker.io/bitnamicharts` at `28.0.12`. `helm dependency build` is the plausible
first failure on the first Jenkins run, and the fix is one line in `Chart.yaml`.

## Secrets

Secrets are **not** injected by the pipeline. There is no `loadVaultSecrets` call in `Jenkinsfile_CNP`.
The chart's `keyVaults:` block mounts them as a properties volume under `/mnt/secrets`, and
`getPropertiesVolumeSecrets` from `libs/cloud-native-platform` reads that volume at boot and injects each
value into `process.env` under the secret's `alias`, where `config`'s
`custom-environment-variables.json` mapping picks it up.

The list is exactly five, and the names are fixed by `deed-poll-infra` — read them, do not rename them
here:

| Secret | Alias the app reads | Created by |
|---|---|---|
| `app-insights-connection-string` | `APPLICATION_INSIGHTS_CONNECTION_STRING` | `app-insights.tf` |
| `redis-url` | `REDIS_URL` | `redis.tf` |
| `web-session-secret` | `SESSION_SECRET` | `key-vault.tf`, which **generates** it |
| `web-s2s-secret` | `S2S_SECRET` | `s2s.tf`, which **copies** it from the platform's `s2s-{env}` vault |
| `web-idam-client-secret` | `IDAM_CLIENT_SECRET` | `key-vault.tf` ([deed-poll-infra#52](https://github.com/hmcts/deed-poll-infra/pull/52)), which **generates** it; IDAM's pipeline reads it into the `deed-poll-web` client ([idam-access-config#1095](https://github.com/hmcts/idam-access-config/pull/1095)) |

**Citizen sign-in, and the order it deploys in** (plan `docs/plans/20261201-citizen-sign-in.md`, decision 9).
The chart derives `IDAM_ISSUER_URL` (`https://hmcts-access.{env}.platform.hmcts.net/o`), `IDAM_CLIENT_ID`
(`deed-poll-web`) and `IDAM_REDIRECT_URI` (the ingress host plus `/oauth2/callback`) from
`global.environment`; the AAT and preview templates restate the redirect beside their own host, and preview
uses AAT's IDAM. A deployed pod refuses to start without all four (`src/auth/idam-settings.ts`). So:
deed-poll-infra#52 must have applied in an environment before this chart deploys there (preview mounts
AAT's vault), and #1095 must have applied before anyone can sign in. Prod needs its issuer
(`hmcts-access.service.gov.uk`) by a flux override, its redirect URIs in #1095's successor, and the
test-user grants removed. Front Door's WAF cookie exclusion must name `__Host-connect.sid`
(azure-platform-terraform#3323).

`web-s2s-secret` is the only one of the five this product does not originate.
`service-auth-provider-api` validates a one-time password derived from a shared secret that lives in the
platform's own `s2s-{env}` vault, written there by whoever registers the microservice
([`service-auth-provider-app#1140`](https://github.com/hmcts/service-auth-provider-app/pull/1140)). The pods
cannot read that vault and should not be granted access to it, so `s2s.tf` copies the value across —
[`deed-poll-infra#18`](https://github.com/hmcts/deed-poll-infra/pull/18), **open, and it must apply before
the next deploy.** Until it does, the chart names a secret the vault does not hold.

Four things worth knowing:

- **`web-session-secret` is deliberately not `admin-session-secret`.** Two frontends sharing one signing
  key would make a cookie forged against the caseworker service portable to the public one.
- **There is no database secret, and adding one would break the deploy.** The chart fails on a secret that
  is not in the vault, and this service must not open a database at all.
- **This fails silently, which is why there is a test for it.**
  `getPropertiesVolumeSecrets` swallows a chart it cannot find or parse and returns an empty alias map. The
  pod does not crash — every secret simply arrives under its Key Vault name instead of its alias, and the
  first symptom is an unsigned session or a missing connection string, in AAT only.
  `src/deployment-chart.test.ts` resolves the chart from the same relative path `src/app.ts` does and
  asserts the list and the aliases. It is also why `charts/` must stay out of `.dockerignore`: the runtime
  image needs that `values.yaml`.

### Adding a secret

1. Add it to `hmcts/deed-poll-infra` — this repo owns no Terraform, so the secret cannot be created here.
2. Add it to `keyVaults.deed-poll.secrets` in `charts/deed-poll-web/values.yaml`, with an `alias`.
3. Map the alias in `config/custom-environment-variables.json` so `config` exposes it.
4. Update `src/deployment-chart.test.ts` — it asserts the list is exactly what the chart declares, and that
   each alias is a variable the config mapping actually reads.

## Environment variables

Everything the app reads, and where each comes from, is tabulated in
[`external-dependencies.md`](external-dependencies.md). The short version, as at 2026-09-21: `REDIS_URL`,
`APPLICATION_INSIGHTS_CONNECTION_STRING`, `SESSION_SECRET` and `S2S_SECRET` arrive from the vault;
`WEB_PUBLIC_URL` is set by both values templates to `https://${SERVICE_FQDN}`; `DEED_POLL_API_URL`, `S2S_URL`
and `S2S_MICROSERVICE` are set by `values.yaml`, with preview overriding the two URLs to **AAT's** services
rather than preview ones. `PAYMENT_REDIRECT_ORIGINS` is set by the AAT and preview templates to GOV.UK Pay's card origin (since
2026-12-10) and by nothing production reads; `GTM_CONTAINER_ID` remains unset in the chart.

### Two boot-time guards, and why they differ

- **`SESSION_SECRET`** — `src/security/session.ts` throws in production if it is still the placeholder
  published in this repo, or shorter than 32 characters. The error names the rule, never the value.
- **The deployed-configuration check** — `src/deployed-configuration.ts`, called from `createApp`
  immediately after `getPropertiesVolumeSecrets` and before anything connects. In production it refuses to
  start the pod when `DEED_POLL_API_URL` is absent or still points at the local mock, when S2S is
  unconfigured or half-configured, or when `WEB_PUBLIC_URL` is absent or not https. It collects every
  problem before throwing, so one restart names all of them rather than one per deploy.

**Crash rather than serve** is the deliberate trade in both. A pod that will not start is visible
immediately — readiness never passes and the release fails — whereas one that starts and cannot submit an
application looks healthy on every dashboard. Note `NODE_ENV=production` in **every** deployed environment
including preview, because the `Dockerfile` sets it, so "production" here means "deployed".

**`PAYMENT_REDIRECT_ORIGINS` is deliberately not one of those conditions**, even though the old Fees & Pay
plan's task 5 asked for it. Production does not set it, because there is no live GOV.UK Pay key yet; refusing
to boot without it would take every page down to protect a payment leg that cannot work there. Payment fails
closed instead. `external-dependencies.md` has the full reasoning and the trigger for reversing it.

## Health probes

Set explicitly in `values.yaml` rather than left to the `nodejs` chart's defaults:

```yaml
nodejs:
  readinessPath: /health/readiness
  livenessPath: /health/liveness
```

Both are served by `healthcheck()` from `libs/cloud-native-platform`, mounted in `src/app.ts`. Readiness
checks Redis. It does **not** check `deed-poll-api`, so a pod comes up healthy while the journey is
uncompletable from the first saved page (answers are saved in the api's draft, not the session) — that is intentional, but do not read a green readiness probe as "the
service works".

**The status code is now trustworthy.** `healthcheck-middleware` used to call `res.json(result).status(...)`,
which set the status after the response had been flushed, so a `DOWN` check still answered `200` and both
Kubernetes probes were decorative. It now calls `res.status(...).json(result)` and answers `503` on `DOWN` —
see `docs/upstream-fixes.md`, and note that the preview-Redis reasoning above depends on the honest `503`.
`e2e-tests/tests/smoke.spec.ts` still asserts the body as well, because liveness carries no checks and so
says `UP` whatever the pod can actually reach.

## Preview environments

One per pull request, created by the pipeline on the `cft-preview-01-aks` cluster and removed when the PR
closes.

- Release: `deed-poll-web-pr-<n>`
- Namespace: `deed-poll`
- Host: `${SERVICE_FQDN}`
- Its own ephemeral Redis, as above. No database, and no per-PR Postgres server — the
  `flexibleserver: deed-poll-preview` block that used to create one was removed with the `postgresql`
  subchart.

## Debugging a deployed pod

```bash
az login
az aks get-credentials --resource-group cft-preview-01-rg --name cft-preview-01-aks

kubectl -n deed-poll get pods
kubectl -n deed-poll describe pod <pod>
kubectl -n deed-poll logs <pod>
kubectl -n deed-poll get events --sort-by='.lastTimestamp'
```

| Symptom | Look at |
|---|---|
| `CrashLoopBackOff` at boot | `SESSION_SECRET`. `src/security/session.ts` throws in production on the published placeholder, or a secret shorter than 32 characters |
| Readiness never passes | Redis. In preview, whether the `redis` subchart came up; in AAT, whether `redis-url` resolved |
| Pages render unstyled | The asset manifest — `yarn build` must have run in the image build |
| Every secret has the wrong name | The chart `values.yaml` is missing from the image. Check `.dockerignore` still permits `charts/` |
| `helm dependency build` fails | The bitnami repository URL, above |
| Pod healthy, journey dies at the first Continue | `deed-poll-api` cannot be reached or does not serve `/citizen/applications`: every page save is a call to it, and a refusal shows the "service unavailable" copy without ending the session. Check `DEED_POLL_API_URL`, `S2S_*` and that the citizen's IDAM bearer is accepted. Not deployed yet is expected, and tracked in `external-dependencies.md` |

Rendering the chart locally, which needs no cluster:

```bash
helm dependency build charts/deed-poll-web
helm lint charts/deed-poll-web
helm template charts/deed-poll-web -f charts/deed-poll-web/values.yaml
```

The two `*.template.yaml` files are `envsubst` inputs, not valid Helm values on their own — `${IMAGE_NAME}`
and `${SERVICE_FQDN}` are substituted by `helmInstall`. Substitute them by hand before templating with one
of those files, or an unset variable silently becomes an empty image reference.

## Recovering a stuck Helm release

```bash
helm -n deed-poll status <release>
helm -n deed-poll history <release>
helm -n deed-poll rollback <release> <revision>
helm -n deed-poll uninstall <release> --no-hooks   # last resort
```

## Monitoring

Application Insights, shared across all three deed-poll services, created in `deed-poll-infra`. The
`serviceName` this app reports under is set in `config/default.json` (`deed-poll-web`) — it is what
distinguishes this service's telemetry from the sister repo's in one shared resource.

Telemetry carries paths, never query strings: `query-redacting-span-processor.ts` in `libs/cloud-native-platform`
strips them from every request and dependency span, automatic or not, so an `/oauth2/callback?code=…` never reaches
App Insights. Security and business events (`sign-in`, `sign-out`, `session-timeout`, `csrf-refused`,
`rate-limited`, `payment-started`, `submitted`, `submission-refused` and the rest) are single JSON `console.info`
lines from `src/security/security-event.ts`, shipped by console collection. Each carries a fixed name, a fixed
reason and the route pattern, and no uid, email, IP, draft, payment or session id, token or file name.

On `SIGTERM` the server stops accepting connections, closes idle ones and exits once it has closed, or at a hard
10 s deadline (`src/server-lifecycle.ts`). That assumes the pod's `terminationGracePeriodSeconds` is above 10. This
chart's values set none, so it is whatever the HMCTS `nodejs` chart renders, or Kubernetes' default of 30 if that
sets none either. An unhandled rejection or uncaught exception exits 1, after flushing batched telemetry (bounded at
2 s) so the fault App Insights records is sent before the process goes. The handlers are installed after
`createApp()`, so App Insights' own listener records the fault first.

## References

- [`PIPELINES.md`](PIPELINES.md) — the Jenkins pipeline, what each stage runs, and the gaps before a green
  deploy
- [`external-dependencies.md`](external-dependencies.md) — environment variables, and everything owed from
  outside the team
- [`plans/jenkins-pipeline-cutover.md`](plans/jenkins-pipeline-cutover.md) — why the repo looks like this
- `Jenkinsfile_CNP` — `nodejs` / `deed-poll` / `web`, and the reasons its body is empty
