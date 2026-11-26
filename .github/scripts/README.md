# `.github/scripts`

One script, and nothing calls it.

This repo deploys through **Jenkins CNP** ([`docs/PIPELINES.md`](../../docs/PIPELINES.md)). The Jenkins
cutover deleted `.github/workflows/` in its entirety — 45 files, including the job folders this README used
to index and the five scripts that lived in them (`detect-affected-apps.sh`, `generate-build-metadata.sh`,
`set-image-variables.sh`, `deploy-preview.sh`, `get-deployment-urls.sh`). Nothing under `.github/` runs CI
now; `renovate.json` and `osv-scanner.toml` stay because Renovate and OSV read them from GitHub directly.

## `setup-sonarcloud-project.sh`

Creates the SonarCloud project named by `sonar-project.properties` if it does not exist, reading
`sonar.projectKey`, `sonar.projectName` and `sonar.organization` and needing `SONAR_TOKEN` in the
environment.

**Its caller was one of the deleted workflows.** Jenkins' Sonar stage runs `sonar-scanner` configured by
`sonar-project.properties` and does not invoke this. It is kept, unwired, for the same reason
`osv-scanner.toml` is: the configuration it depends on is still current, so it can be run by hand once —

```bash
export SONAR_TOKEN="…"
./.github/scripts/setup-sonarcloud-project.sh
```

— if the project turns out not to exist when the Sonar stage first runs. Delete it once that is settled.
