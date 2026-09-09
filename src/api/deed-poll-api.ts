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
import type { ApiConfig } from "@hmcts/deed-poll-api-client";

/** The mock API's port. `yarn dev` starts it there; nothing in production relies on this default. */
const DEFAULT_BASE_URL = "http://localhost:3200";

export function apiConfig(): ApiConfig {
  const timeout = Number(process.env.DEED_POLL_API_TIMEOUT_MS);

  return {
    baseUrl: process.env.DEED_POLL_API_URL ?? DEFAULT_BASE_URL,
    // An unset or unparseable override falls back to the adapter's own default rather than to NaN,
    // which `AbortSignal.timeout` rejects outright — a bad env var must not take the service down.
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : undefined
  };
}
