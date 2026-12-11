import { existsSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { globSync } from "glob";
import { load as yamlLoad } from "js-yaml";
import { describe, expect, it } from "vitest";

// `src/app.ts` resolves this path relative to its own directory, and `getPropertiesVolumeSecrets`
// swallows a missing or unparseable chart: the aliases below are silently dropped and every secret
// arrives under its Key Vault name instead, which only shows up as a missing env var in a deployed
// environment. So the chart is asserted from the same relative path the application uses.
const APP_DIR = path.dirname(fileURLToPath(import.meta.url));
const CHART_DIR = path.join(APP_DIR, "../charts/deed-poll-web");
const VAULT = "deed-poll";

describe("charts/deed-poll-web", () => {
  it("should read exactly the five secrets the shared vault in hmcts/deed-poll-infra creates", () => {
    const values = readValues("values.yaml");

    expect(values.nodejs.keyVaults).toEqual({
      // The vault name the cnp-module-key-vault default resolves to, `{product}-{env}` — a product, not
      // a component.
      [VAULT]: {
        secrets: [
          { name: "app-insights-connection-string", alias: "APPLICATION_INSIGHTS_CONNECTION_STRING" },
          { name: "redis-url", alias: "REDIS_URL" },
          // Not the sister repo's `admin-session-secret`: a shared signing key would make a cookie
          // forged against the caseworker service portable to this public one.
          { name: "web-session-secret", alias: "SESSION_SECRET" },
          // Copied into this vault from the platform's `s2s-{env}` by `s2s.tf` in `hmcts/deed-poll-infra`.
          // Not generated there — S2S validates a one-time password derived from it.
          { name: "web-s2s-secret", alias: "S2S_SECRET" },
          // The `deed-poll-web` IDAM client's secret (deed-poll-infra#52). Not admin's: two clients sharing a
          // secret could each complete the other's code exchange.
          { name: "web-idam-client-secret", alias: "IDAM_CLIENT_SECRET" }
        ]
      }
    });
  });

  it("should alias every secret to an environment variable the application actually reads", () => {
    const secrets = readValues("values.yaml").nodejs.keyVaults?.[VAULT].secrets ?? [];
    const readByConfig = readFileSync(path.join(APP_DIR, "../config/custom-environment-variables.json"), "utf8");
    // Sources as well as the `config` mapping, because not every variable goes through `config`:
    // `service-auth-token.ts` and `deed-poll-api.ts` read `process.env` directly and on purpose — `config`
    // resolves its files at import time, before `getPropertiesVolumeSecrets` has mounted the vault.
    const sources = globSync("**/*.ts", { cwd: APP_DIR, ignore: ["**/*.test.ts"] })
      .map((file) => readFileSync(path.join(APP_DIR, file), "utf8"))
      .join("\n");

    expect(secrets).toHaveLength(5);
    for (const { alias } of secrets) {
      // A secret aliased to a name nothing reads is a secret mounted for nobody — and the failure is
      // silent, because the pod starts perfectly well without it.
      expect(readByConfig.includes(`"${alias}"`) || sources.includes(`"${alias}"`), `nothing reads ${alias}`).toBe(true);
    }
  });

  it("should set the internal addresses and the S2S identity the application needs", () => {
    const environment = readValues("values.yaml").nodejs.environment ?? {};

    // Templated on `global.environment` rather than hard-coded, so one file serves every environment.
    // Both are cluster-internal and cleartext, which is the only scheme either is served on.
    expect(environment.DEED_POLL_API_URL).toBe(
      "http://deed-poll-api-{{ .Values.global.environment }}.service.core-compute-{{ .Values.global.environment }}.internal"
    );
    expect(environment.S2S_URL).toBe(
      "http://rpe-service-auth-provider-{{ .Values.global.environment }}.service.core-compute-{{ .Values.global.environment }}.internal"
    );
    // Lower snake_case, as S2S requires and `readServiceAuthConfig` asserts. A hyphen is the usual
    // mistake and earns a 403 that reads as an unregistered microservice.
    expect(environment.S2S_MICROSERVICE).toMatch(/^[a-z0-9_]+$/);
    expect(environment.S2S_MICROSERVICE).toBe("deed_poll_web");
  });

  it("should sign citizens in through HMCTS Access with the deed-poll-web client, back to this host", () => {
    const nodejs = readValues("values.yaml").nodejs;
    const environment = nodejs.environment ?? {};

    expect(environment.IDAM_ISSUER_URL).toBe("https://hmcts-access.{{ .Values.global.environment }}.platform.hmcts.net/o");
    expect(environment.IDAM_CLIENT_ID).toBe("deed-poll-web");
    // IDAM accepts only a redirect registered verbatim, so it has to be the ingress host plus the callback.
    expect(environment.IDAM_REDIRECT_URI).toBe(`https://${nodejs.ingressHost}/oauth2/callback`);
  });

  it("should restate the IDAM redirect beside every overridden ingress host", () => {
    // `helmInstall` overrides `ingressHost` in both templates, so the redirect inherited from `values.yaml`
    // would name a host the pod is not served on, and IDAM would refuse it after the citizen signed in.
    for (const template of ["values.aat.template.yaml", "values.preview.template.yaml"]) {
      const environment = readValues(template).nodejs.environment;

      // biome-ignore lint/suspicious/noTemplateCurlyInString: literal pipeline placeholder, see above
      expect(environment?.IDAM_REDIRECT_URI, `${template} keeps a redirect for another host`).toBe("https://${SERVICE_FQDN}/oauth2/callback");
    }
  });

  it("should point preview at AAT's api and S2S, because neither has a preview instance", () => {
    // `global.environment` is `preview` there, and neither `deed-poll-api-preview...` nor
    // `rpe-service-auth-provider-preview...` exists: api's preview deploys are per-PR hosts, and S2S is a
    // shared platform service with no preview instance at all. Inheriting the templated values from
    // `values.yaml` would give a PR two addresses that resolve to nothing.
    const environment = readValues("values.preview.template.yaml").nodejs.environment ?? {};

    expect(environment.DEED_POLL_API_URL).toBe("http://deed-poll-api-aat.service.core-compute-aat.internal");
    expect(environment.S2S_URL).toBe("http://rpe-service-auth-provider-aat.service.core-compute-aat.internal");
    // There is no preview IDAM either.
    expect(environment.IDAM_ISSUER_URL).toBe("https://hmcts-access.aat.platform.hmcts.net/o");
  });

  it("should never point a deployed pod at the in-memory mock", () => {
    // `src/api/deed-poll-api.ts` defaults to `http://localhost:3200`, so an unset or localhost value in a
    // values file is a deployed pod talking to a mock that is not there.
    for (const file of ["values.yaml", "values.aat.template.yaml", "values.preview.template.yaml"]) {
      const apiUrl = readValues(file).nodejs.environment?.DEED_POLL_API_URL ?? "";

      expect(apiUrl, `${file} points DEED_POLL_API_URL at a local address`).not.toMatch(/localhost|127\.0\.0\.1|:3200/);
    }
  });

  it("should hold no Fees & Pay or GOV.UK Pay credential, fee or account identifier", () => {
    // `deed-poll-api` owns GOV.UK Pay (plan `20261210-govuk-pay-cutover.md`): it holds the key, the fee and the
    // payment state. None of its credentials belong in this repo (nor any Fees & Pay one, from before it), and a
    // chart is where one would first appear — `PAYMENT_REDIRECT_ORIGINS` is an origin list, not a secret.
    const forbidden = [
      /gov-?pay/i,
      /govuk-?pay/i,
      /hmcts_org_id/i,
      /fee-?code/i,
      /fee-?register/i,
      /service-?request/i,
      /payment-?api-?key/i,
      /card-?payment/i
    ];

    for (const file of ["values.yaml", "values.aat.template.yaml", "values.preview.template.yaml"]) {
      const contents = readFileSync(path.join(CHART_DIR, file), "utf8")
        .split("\n")
        .filter((line) => !line.trim().startsWith("#"))
        .join("\n");

      for (const pattern of forbidden) {
        expect(contents, `${file} appears to carry Fees & Pay configuration (${pattern})`).not.toMatch(pattern);
      }
    }
  });

  it("should run as the service account bound to the deed-poll workload identity", () => {
    const nodejs = readValues("values.yaml").nodejs;

    expect(nodejs.useWorkloadIdentity).toBe(true);
    expect(nodejs.saEnabled).toBe(true);
    expect(nodejs.aadIdentityName).toBeUndefined();
  });

  it("should resolve the chart from the path the application reads it from", () => {
    // The path below is a private const in `src/app.ts`, so this file can only recompute it — and a test
    // that recomputes a path asserts nothing about the application. Reading it out of the source is what
    // makes the two move together: if `app.ts` points somewhere else, the aliases asserted here are not
    // the ones the deployed app applies.
    expect(readFileSync(path.join(APP_DIR, "app.ts"), "utf8")).toContain('path.join(__dirname, "../charts/deed-poll-web/values.yaml")');
  });

  it("should not mount redis-url in preview, where the ephemeral cache is set as an environment variable", () => {
    // `getPropertiesVolumeSecrets` writes every mounted secret to `process.env` under its chart alias and
    // consults its `omit` list only on the local Azure-vault path, so a mounted `redis-url` overwrites the
    // `REDIS_URL` the preview template sets and points the PR at AAT's shared cache. Helm replaces a list
    // rather than merging it, so the preview list has to be spelled out in full, minus that one entry.
    const previewSecrets = readValues("values.preview.template.yaml").nodejs.keyVaults?.[VAULT].secrets ?? [];

    // Derived from `values.yaml` rather than spelled out again, so that a secret added there and not to
    // the preview list fails here instead of going silently unmounted in every PR environment.
    const expected = (readValues("values.yaml").nodejs.keyVaults?.[VAULT].secrets ?? []).filter(({ name }) => name !== "redis-url");

    expect(previewSecrets).toEqual(expected);
    expect(previewSecrets.map(({ name }) => name)).not.toContain("redis-url");
  });

  it("should override values.yaml from per-environment templates, which helmInstall appends rather than renders over it", () => {
    // `helmInstall` in `hmcts/cnp-jenkins-library` does `envsubst < values.template.yaml > values.yaml`,
    // so a file with that exact name *replaces* the shared defaults instead of layering on them: the vault
    // list, both workload-identity switches, `applicationPort`, both probe paths and
    // `redis.enabled: false` would all be gone from every non-preview deploy. No mounted secrets means
    // `getPropertiesVolumeSecrets` returns an empty alias map without throwing, `REDIS_URL` falls back to
    // `config/default.json`'s localhost and the pod crash-loops — and `redis.enabled` going missing enables
    // the ephemeral subchart in AAT and prod.
    // A `values.${environment}.template.yaml` renders to its own file and is appended, which is the shape
    // every override here has to keep. This fails only on a real Jenkins run, hence the test.
    expect(
      existsSync(path.join(CHART_DIR, "values.template.yaml")),
      // The `${environment}` below is the literal filename pattern being described, not an interpolation.
      // As a template literal it would resolve against a variable and the message would stop naming the
      // convention it is telling you to follow.
      // biome-ignore lint/suspicious/noTemplateCurlyInString: literal filename pattern, see above
      "values.template.yaml overwrites values.yaml — name it values.${environment}.template.yaml"
    ).toBe(false);

    for (const environment of ["aat", "preview"]) {
      expect(existsSync(path.join(CHART_DIR, `values.${environment}.template.yaml`)), `no override template for ${environment}`).toBe(true);
    }
  });

  it("should not set global.environment, which helmInstall passes with --set and a values file cannot win", () => {
    // The vault name is `{product}-{env}` and `hmcts/deed-poll-infra` creates no `deed-poll-preview`, so a
    // value that did take effect would point the SecretProviderClass at a vault that does not exist and
    // leave pods in ContainerCreating.
    for (const template of ["values.aat.template.yaml", "values.preview.template.yaml"]) {
      expect(readValues(template).global?.environment, `${template} sets global.environment`).toBeUndefined();
    }
  });

  it("should give the preview redis a probe budget that survives Dynatrace instrumentation", () => {
    // HDPI-8155: the chart-default 2s exec-probe budget leaves redis Running-but-not-Ready on preview, and
    // a master missing from its Service endpoints crash-loops the web pod — `getRedisClient` is awaited
    // during `createApp()` under a top-level `await`. `apps/pcs/pcs-frontend` measured 3.4-4.1s.
    const master = readValues("values.preview.template.yaml").redis?.master;

    expect(master?.readinessProbe?.timeoutSeconds).toBeGreaterThanOrEqual(10);
    expect(master?.livenessProbe?.timeoutSeconds).toBeGreaterThanOrEqual(10);
  });

  it("should use only the substitutions envsubst can expand", () => {
    // `helmInstall` runs the templates through `envsubst`, which expands `$VAR` and `${VAR}` and nothing
    // else. A `${VAR:-default}` reaches Helm as that literal string, and a literal in the vault name or
    // the ingress host fails at deploy time rather than here.
    for (const template of ["values.aat.template.yaml", "values.preview.template.yaml"]) {
      // Comments are skipped: `envsubst` rewrites them too, but a mangled comment deploys perfectly well,
      // and the templates explain this rule by quoting the syntax it forbids.
      const values = readFileSync(path.join(CHART_DIR, template), "utf8")
        .split("\n")
        .filter((line) => !line.trim().startsWith("#"));

      expect(values.join("\n"), `${template} uses a substitution envsubst leaves as a literal`).not.toMatch(/\$\{[A-Za-z_][A-Za-z0-9_]*[:\-+?]/);
    }
  });

  it("should point both probes at the paths the healthcheck middleware answers on", () => {
    const values = readValues("values.yaml");

    expect(values.nodejs.readinessPath).toBe("/health/readiness");
    expect(values.nodejs.livenessPath).toBe("/health/liveness");
  });

  it("should take the image and the ingress host from the variables helmInstall exports", () => {
    for (const template of ["values.aat.template.yaml", "values.preview.template.yaml"]) {
      const contents = readFileSync(path.join(CHART_DIR, template), "utf8");

      // The chart file contains this text literally. `IMAGE_NAME` and `SERVICE_FQDN` are exported by
      // `helmInstall` and substituted by the pipeline, so the assertion is that the placeholder is still
      // there for it to substitute — interpolating here would assert the opposite.
      // biome-ignore lint/suspicious/noTemplateCurlyInString: literal pipeline placeholder, see above
      expect(contents).toContain("image: ${IMAGE_NAME}");
      // biome-ignore lint/suspicious/noTemplateCurlyInString: as above — a literal pipeline placeholder.
      expect(contents).toContain("ingressHost: ${SERVICE_FQDN}");
    }
  });

  it("should set the service's public origin, which the deployed-configuration check requires", () => {
    for (const template of ["values.aat.template.yaml", "values.preview.template.yaml"]) {
      const environment = readValues(template).nodejs.environment;

      // The expected value is literal — the chart holds `https://${SERVICE_FQDN}` for the pipeline to
      // substitute. The `${template}` in the failure message on the same line is a real interpolation,
      // which is why the rule cannot tell the two apart and has to be suppressed rather than satisfied.
      // biome-ignore lint/suspicious/noTemplateCurlyInString: literal pipeline placeholder, see above
      expect(environment?.WEB_PUBLIC_URL, `${template} has lost the public origin`).toBe("https://${SERVICE_FQDN}");
    }
  });

  it("should permit GOV.UK Pay's card origin in every environment but prod", () => {
    for (const template of ["values.aat.template.yaml", "values.preview.template.yaml"]) {
      const environment = readValues(template).nodejs.environment;

      expect(environment?.PAYMENT_REDIRECT_ORIGINS, `${template} has lost the card origin`).toBe("https://card.payments.service.gov.uk");
    }

    // Flux deploys AAT, demo and ITHC from values.yaml alone, so the origin has to be there too; prod renders it empty,
    // which `payment-origins.ts` treats as unset and so refuses every payment redirect until a live key exists.
    expect(readValues("values.yaml").nodejs.environment?.PAYMENT_REDIRECT_ORIGINS).toBe(
      "{{ if eq .Values.global.environment `prod` }}{{ else }}https://card.payments.service.gov.uk{{ end }}"
    );
  });

  it("should depend on nodejs and redis, and on none of the deleted template applications", () => {
    const chart = yamlLoad(readFileSync(path.join(CHART_DIR, "Chart.yaml"), "utf8")) as Chart;

    // Redis survives the collapse deliberately: a preview environment needs a cache of its own.
    expect(chart.dependencies.map(({ name }) => name)).toEqual(["nodejs", "redis"]);
    expect(chart.dependencies.find(({ name }) => name === "nodejs")?.version).toBe("3.3.2");
    // A `file://` dependency on a directory that no longer exists fails `helm dependency build`.
    expect(chart.dependencies.every(({ repository }) => !repository.startsWith("file://"))).toBe(true);
    // Bitnami's HTTP index points at oci:// URLs, which Flux cannot follow from an HTTP repository: the HelmRelease
    // fails with `unsupported protocol scheme "oci"` and no pod is created (ITHC, 2026-12-10).
    expect(chart.dependencies.find(({ name }) => name === "redis")?.repository).toBe("oci://registry-1.docker.io/bitnamicharts");
  });

  it("should enable redis only for preview, where it is ephemeral and unauthenticated", () => {
    expect(readValues("values.yaml").redis?.enabled).toBe(false);

    const preview = readValues("values.preview.template.yaml");
    expect(preview.redis?.enabled).toBe(true);
    expect(preview.redis?.master?.persistence?.enabled).toBe(false);
    expect(preview.nodejs.environment?.REDIS_URL).toBe("redis://{{ .Release.Name }}-redis-master:6379");
  });
});

function readValues(file: string): Values {
  return yamlLoad(readFileSync(path.join(CHART_DIR, file), "utf8")) as Values;
}

interface Values {
  global?: { environment?: string };
  nodejs: {
    aadIdentityName?: string;
    ingressHost?: string;
    useWorkloadIdentity?: boolean;
    saEnabled?: boolean;
    readinessPath?: string;
    livenessPath?: string;
    environment?: Record<string, string>;
    keyVaults?: Record<string, { secrets: { name: string; alias?: string }[] }>;
  };
  redis?: {
    enabled?: boolean;
    master?: {
      persistence?: { enabled?: boolean };
      readinessProbe?: { timeoutSeconds?: number };
      livenessProbe?: { timeoutSeconds?: number };
    };
  };
}

interface Chart {
  dependencies: { name: string; version: string; repository: string }[];
}
