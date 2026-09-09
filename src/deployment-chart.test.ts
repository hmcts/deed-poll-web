import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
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
  it("should read exactly the three secrets the shared vault in hmcts/deed-poll-infra creates", () => {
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
          { name: "web-session-secret", alias: "SESSION_SECRET" }
        ]
      }
    });
  });

  it("should alias every secret to an environment variable the application actually reads", () => {
    const secrets = readValues("values.yaml").nodejs.keyVaults?.[VAULT].secrets ?? [];
    const readByConfig = readFileSync(path.join(APP_DIR, "../config/custom-environment-variables.json"), "utf8");

    expect(secrets).toHaveLength(3);
    for (const { alias } of secrets) {
      expect(readByConfig).toContain(`"${alias}"`);
    }
  });

  it("should point both probes at the paths the healthcheck middleware answers on", () => {
    const values = readValues("values.yaml");

    expect(values.nodejs.readinessPath).toBe("/health/readiness");
    expect(values.nodejs.livenessPath).toBe("/health/liveness");
  });

  it("should take the image and the ingress host from the variables helmInstall exports", () => {
    for (const template of ["values.template.yaml", "values.preview.template.yaml"]) {
      const contents = readFileSync(path.join(CHART_DIR, template), "utf8");

      expect(contents).toContain("image: ${IMAGE_NAME}");
      expect(contents).toContain("ingressHost: ${SERVICE_FQDN}");
    }
  });

  it("should depend on nodejs and redis, and on none of the deleted template applications", () => {
    const chart = yamlLoad(readFileSync(path.join(CHART_DIR, "Chart.yaml"), "utf8")) as Chart;

    // Redis survives the collapse deliberately: a preview environment needs a cache of its own.
    expect(chart.dependencies.map(({ name }) => name)).toEqual(["nodejs", "redis"]);
    // A `file://` dependency on a directory that no longer exists fails `helm dependency build`.
    expect(chart.dependencies.every(({ repository }) => !repository.startsWith("file://"))).toBe(true);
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
  nodejs: {
    readinessPath?: string;
    livenessPath?: string;
    environment?: Record<string, string>;
    keyVaults?: Record<string, { secrets: { name: string; alias?: string }[] }>;
  };
  redis?: {
    enabled?: boolean;
    master?: { persistence?: { enabled?: boolean } };
  };
}

interface Chart {
  dependencies: { name: string; repository: string }[];
}
