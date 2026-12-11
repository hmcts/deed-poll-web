/**
 * Where `deed-poll-api` is, for this process.
 *
 * The adapter takes its base URL and timeout as arguments and reads nothing from the environment
 * itself, so that the one place they are decided is here.
 *
 * Read from `process.env` rather than through the `config` package on purpose. `config` resolves its
 * files against the working directory at IMPORT time, and `app.ts` deliberately imports it only after
 * `getPropertiesVolumeSecrets` has mounted the cluster's secrets into the environment — a static
 * `import config from "config"` in a module a page pulls in would run before that. Reading the
 * environment lazily, per call, is correct at any point in the startup sequence.
 */
import type { ApiConfig, ServiceTokenProvider } from "@hmcts/deed-poll-api-client";
import { logApiFailure } from "./log-api-failure.js";
import { createServiceAuthTokenProvider, readServiceAuthConfig } from "./service-auth-token.js";

/** The mock API's port. `yarn dev` starts it there; nothing in production relies on this default. */
const DEFAULT_BASE_URL = "http://localhost:3200";

/**
 * The live provider, and the configuration it was built from.
 *
 * Module state, which nothing else here has, and for one reason: the provider *is* the token cache and
 * the single-flight latch. `apiConfig()` is called per call site, so building a provider each time
 * would lease a fresh token for every request and defeat both. Keyed on the configuration so that
 * changing the environment — which only a test does — yields a new provider rather than a stale one.
 */
let provider: { key: string; getServiceToken: ServiceTokenProvider } | null = null;

export function apiConfig(): ApiConfig {
  const timeout = Number(process.env.DEED_POLL_API_TIMEOUT_MS);

  return {
    baseUrl: process.env.DEED_POLL_API_URL ?? DEFAULT_BASE_URL,
    // An unset or unparseable override falls back to the adapter's own default rather than to NaN,
    // which `AbortSignal.timeout` rejects outright — a bad env var must not take the service down.
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : undefined,
    // Absent where S2S is unconfigured, which is local development against the in-memory mock — it
    // does not enforce the header.
    //
    // OUTSTANDING: nothing yet stops a *deployed* pod reaching here without a provider and calling a
    // real API unauthenticated. The chart sets no S2S variables at all today, so the startup check
    // belongs with the chart work that supplies them (plan Task 5) — adding it before them would
    // simply refuse to boot in AAT.
    getServiceToken: serviceTokenProvider(),
    onFailure: logApiFailure
  };
}

function serviceTokenProvider(): ServiceTokenProvider | undefined {
  const config = readServiceAuthConfig();
  if (config === null) return undefined;

  const key = `${config.url}|${config.microservice}|${config.secret}|${config.timeoutMs}`;
  if (provider?.key !== key) provider = { key, getServiceToken: createServiceAuthTokenProvider(config) };

  return provider.getServiceToken;
}
