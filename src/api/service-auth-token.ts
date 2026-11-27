/**
 * Leases the `ServiceAuthorization` token that every `deed-poll-api` call carries.
 *
 * The API stores and returns an applicant's full personal data, allocates a legal reference and starts
 * a payment, so `openapi.yaml` requires the header on every operation. The citizen is anonymous and
 * never presents a credential — this token identifies *this service*, and it is the only thing
 * standing between the API and any caller who can reach it.
 *
 * Deliberately NOT the shape of `nfdiv-frontend`'s `get-service-auth-token.ts`, which is the closest
 * HMCTS precedent and has four defects this repo cannot inherit (plan decision 4):
 *
 * 1. Its token is a module-level `let` populated by a fire-and-forget call, so it is `undefined` for
 *    the first seconds after boot and every call in that window goes out unauthenticated.
 * 2. It refreshes on a one-hour `setInterval` regardless of the token's own expiry, so a shorter-lived
 *    token expires in service.
 * 3. A failed refresh is logged asynchronously and swallowed; the caller sees a stale token and a 401
 *    it cannot explain.
 * 4. Nothing collapses concurrent refreshes, so a cold cache under load leases once per request.
 *
 * What replaces it: an async provider that returns a classified `ServiceTokenResult` instead of a
 * possibly-undefined string, caches until shortly before the token's real expiry, and collapses
 * concurrent refreshes into one lease.
 *
 * Nothing here logs a secret, a one-time password or a token. A lease failure logs its kind and a
 * message naming the microservice and the status — enough to paste into a ticket, and no more.
 */
import type { ServiceTokenProvider, ServiceTokenResult } from "@hmcts/deed-poll-api-client";
import { TOTP } from "otpauth";

const URL_ENV = "S2S_URL";
const MICROSERVICE_ENV = "S2S_MICROSERVICE";
const SECRET_ENV = "S2S_SECRET";
const TIMEOUT_ENV = "S2S_TIMEOUT_MS";

const LEASE_PATH = "/lease";

/** Shorter than the API's own timeout: leasing is a prerequisite, not the work the applicant waits on. */
const DEFAULT_TIMEOUT_MS = 5_000;

/** Re-lease this far ahead of expiry, so a token cannot expire between the cache check and the API reading it. */
const EXPIRY_MARGIN_MS = 60_000;

/**
 * Assumed lifetime when a leased token carries no readable `exp`.
 *
 * Deliberately short. Re-leasing more often than necessary costs one cheap call; treating an unknown
 * expiry as long-lived means serving expired tokens and a 401 nobody can reproduce.
 */
const ASSUMED_LIFETIME_MS = 5 * 60_000;

/** S2S microservice names are lower snake_case, e.g. `deed_poll_web`. A hyphen is the common mistake. */
const MICROSERVICE_PATTERN = /^[a-z0-9_]+$/;

/**
 * Read and validate the S2S configuration, or answer `null` when there is none.
 *
 * `null` means "no S2S configured", which is the local-development case: the in-memory mock does not
 * enforce the header. Partial configuration is not tolerated — it is a deployment mistake that would
 * otherwise surface as a 401 from the API — so it throws, and is checked at startup rather than on the
 * first applicant's request.
 */
export function readServiceAuthConfig(env: NodeJS.ProcessEnv = process.env): ServiceAuthConfig | null {
  const url = env[URL_ENV]?.trim() ?? "";
  const microservice = env[MICROSERVICE_ENV]?.trim() ?? "";
  // Trimmed because a vault secret routinely arrives with a trailing newline, which is not part of the
  // base32 and yields a one-time password the provider rejects — presenting as an unregistered
  // microservice rather than as a malformed secret.
  const secret = env[SECRET_ENV]?.trim() ?? "";

  const missing = [
    [URL_ENV, url],
    [MICROSERVICE_ENV, microservice],
    [SECRET_ENV, secret]
  ].filter(([, value]) => value === "");

  if (missing.length === 3) return null;
  if (missing.length > 0) {
    throw new Error(`${URL_ENV}, ${MICROSERVICE_ENV} and ${SECRET_ENV} must be set together; missing: ${missing.map(([name]) => name).join(", ")}`);
  }

  let parsed: URL;
  try {
    parsed = new URL(url);
  } catch {
    throw new Error(`${URL_ENV} is not a URL`);
  }

  // Not restricted to https: in every CFT environment S2S is reached on a cluster-internal
  // `service.core-compute-*.internal` address over http, and requiring https would fail every one.
  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
    throw new Error(`${URL_ENV} must be an http or https URL, not ${parsed.protocol}`);
  }

  if (!MICROSERVICE_PATTERN.test(microservice)) {
    throw new Error(`${MICROSERVICE_ENV} must be lower snake_case, like deed_poll_web`);
  }

  try {
    oneTimePassword(secret);
  } catch {
    // The secret itself is never named in the message, and this is why validation happens here: the
    // alternative is discovering it from a 401 with the secret in nobody's reach.
    throw new Error(`${SECRET_ENV} is not a usable base32 secret`);
  }

  const timeout = Number(env[TIMEOUT_ENV]);

  return {
    url,
    microservice,
    secret,
    timeoutMs: Number.isFinite(timeout) && timeout > 0 ? timeout : DEFAULT_TIMEOUT_MS
  };
}

/**
 * Build a provider that leases on demand, caches until shortly before expiry, and never throws.
 *
 * The cache and the in-flight lease are closure state rather than module state, so two providers do
 * not share a token and a test does not have to reach into the module to reset one.
 */
export function createServiceAuthTokenProvider(config: ServiceAuthConfig, logger: Pick<Console, "error"> = console): ServiceTokenProvider {
  let cached: { token: string; expiresAt: number } | null = null;
  let inFlight: Promise<ServiceTokenResult> | null = null;

  return function getServiceToken(): Promise<ServiceTokenResult> {
    if (cached && Date.now() < cached.expiresAt) return Promise.resolve({ ok: true, token: cached.token });

    // Single-flight. One page can make three API calls, and a pod that has just started serves many
    // at once; without this a cold cache leases once per call and S2S rate-limits the service out.
    inFlight ??= leaseAndCache();

    return inFlight;
  };

  async function leaseAndCache(): Promise<ServiceTokenResult> {
    try {
      const result = await lease(config);

      if (!result.ok) {
        logger.error(`Could not lease a ServiceAuthorization token for ${config.microservice}: ${result.error.kind} — ${result.error.message}`);
        return result;
      }

      const expiresAt = expiryOf(result.token);
      // An already-expired token is deliberately not cached: caching it would make every subsequent
      // call miss the cache and lease again, which is the stampede this exists to prevent.
      if (expiresAt > Date.now()) cached = { token: result.token, expiresAt };

      return result;
    } finally {
      inFlight = null;
    }
  }
}

/**
 * One lease call.
 *
 * Every failure is `auth`, including a timeout and an unreachable provider. The distinction that
 * matters to a caller is "this service could not authenticate" versus "the application API is
 * unavailable" — collapsing S2S's own outage into `unavailable` would lose exactly that, and point an
 * investigation at the wrong service. Which S2S failure it was lives in the message.
 */
async function lease(config: ServiceAuthConfig): Promise<ServiceTokenResult> {
  let password: string;
  try {
    password = oneTimePassword(config.secret);
  } catch {
    return { ok: false, error: { kind: "auth", message: `${SECRET_ENV} is not a usable base32 secret` } };
  }

  let response: Response;
  try {
    response = await fetch(`${withoutTrailingSlashes(config.url)}${LEASE_PATH}`, {
      method: "POST",
      headers: { "content-type": "application/json", accept: "text/plain" },
      body: JSON.stringify({ microservice: config.microservice, oneTimePassword: password }),
      signal: AbortSignal.timeout(config.timeoutMs)
    });
  } catch (error) {
    const name = error instanceof Error ? error.name : "";
    const timedOut = name === "TimeoutError" || name === "AbortError";

    return {
      ok: false,
      error: {
        kind: "auth",
        message: timedOut
          ? `service-auth-provider-api did not answer a lease for ${config.microservice} in time`
          : `service-auth-provider-api could not be reached to lease a token for ${config.microservice}`
      }
    };
  }

  if (!response.ok) {
    // The body is not read: a refusal names the microservice and the one-time password window, and
    // neither belongs in a log.
    return {
      ok: false,
      error: { kind: "auth", status: response.status, message: `service-auth-provider-api refused a lease for ${config.microservice} (${response.status})` }
    };
  }

  let token: string;
  try {
    // `/lease` answers with the bare JWT as text/plain, not as JSON.
    token = (await response.text()).trim();
  } catch {
    return {
      ok: false,
      error: { kind: "auth", status: response.status, message: `service-auth-provider-api answered a lease for ${config.microservice} with an unreadable body` }
    };
  }

  if (!isJwt(token)) {
    return {
      ok: false,
      error: {
        kind: "auth",
        status: response.status,
        message: `service-auth-provider-api answered a lease for ${config.microservice} with something that is not a token`
      }
    };
  }

  return { ok: true, token };
}

/** `digits` and `period` are S2S's, stated rather than defaulted so a library change cannot move them. */
function oneTimePassword(secret: string): string {
  return new TOTP({ secret, digits: 6, period: 30 }).generate();
}

function expiryOf(token: string): number {
  const expiry = jwtExpiry(token);

  return expiry === null ? Date.now() + ASSUMED_LIFETIME_MS : expiry - EXPIRY_MARGIN_MS;
}

/**
 * Read `exp` out of the token, without verifying the signature.
 *
 * Verifying it would need S2S's key and prove nothing useful: the token arrived from S2S over TLS, and
 * `deed-poll-api` is the party that has to trust it. This reads one claim to decide when to re-lease,
 * so a forged `exp` could only cause this service to lease too often or too rarely — never to accept
 * anything. An unreadable token falls back to the assumed lifetime rather than being rejected.
 */
function jwtExpiry(token: string): number | null {
  const payload = token.split(".")[1];
  if (payload === undefined) return null;

  try {
    const claims: unknown = JSON.parse(Buffer.from(payload, "base64url").toString("utf8"));
    const expiry = (claims as { exp?: unknown }).exp;

    return typeof expiry === "number" && Number.isFinite(expiry) ? expiry * 1_000 : null;
  } catch {
    return null;
  }
}

function isJwt(value: string): boolean {
  const parts = value.split(".");

  return parts.length === 3 && parts.every((part) => part.length > 0);
}

function withoutTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}

/** Where S2S is, who we say we are, and the shared secret that proves it. */
export interface ServiceAuthConfig {
  url: string;
  microservice: string;
  /** Base32, as `service-auth-provider-api` issues it. Never logged, never rendered. */
  secret: string;
  timeoutMs: number;
}
