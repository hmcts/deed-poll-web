/**
 * The citizen's IDAM OpenID Connect client: discovery, and the two halves of the authorization-code flow.
 *
 * Ported from deed-poll-admin's `src/auth/idam.ts` (plan `docs/plans/20261201-citizen-sign-in.md`, decision 4),
 * without its refresh grant (decision 5) or its api `GET /me` (a staff concept). Endpoints are discovered from the
 * issuer rather than configured, and PKCE, `state`, the code exchange and ID-token validation are
 * `openid-client`'s, because an almost-correct hand-rolled version accepts tokens it should not.
 */
import * as client from "openid-client";
import { IDAM_SCOPE, type IdamSettings } from "./idam-settings.js";

/**
 * How long a failed discovery holds off the next one: short enough that a sign-in a few seconds after IDAM
 * recovers succeeds, long enough that an outage under load costs IDAM one request per interval.
 */
const DISCOVERY_RETRY_COOLDOWN_MS = 5_000;

/**
 * Marks the `state` of a sign-in that is itself a restart after a callback with no flow in this session, so a second
 * one is shown as a failure rather than restarted again (Birch's review, finding 5).
 */
export const RESTART_STATE_SUFFIX = ".1";

/** The languages IDAM's pages are offered in. Anything else is sent as English. */
const IDAM_LOCALES = new Set(["en", "cy"]);

/**
 * Discovery, cached for the process's lifetime once it succeeds.
 *
 * A pending attempt is shared by every caller that arrives while it runs; a rejected one releases the cache and
 * holds off the next attempt for the cooldown, so the first sign-in after IDAM recovers rediscovers rather than
 * replaying the outage until the pod restarts. Only the attempt that owns the entry may release it.
 */
let discovered: Promise<client.Configuration> | undefined;
let retryNotBefore: number | undefined;

export function resetIdamDiscovery(): void {
  discovered = undefined;
  retryNotBefore = undefined;
}

export async function idamConfiguration(settings: IdamSettings): Promise<client.Configuration> {
  if (!discovered) {
    if (retryNotBefore !== undefined && Date.now() < retryNotBefore) {
      throw new Error("IDAM discovery failed recently; a new attempt is held off until the cooldown ends");
    }
    retryNotBefore = undefined;
    const attempt = client.discovery(new URL(settings.issuerUrl), settings.clientId, settings.clientSecret, undefined, {
      // The local IDAM simulator is plain http, which `openid-client` refuses by default because the code exchange
      // sends the client secret. A deployed pod cannot get here with an http issuer: `assertDeployedConfiguration`
      // refuses to start with one.
      ...(plainHttpPermitted(settings) ? { execute: [client.allowInsecureRequests] } : {}) // NOSONAR typescript:S1874 - local simulator only, see above
    });
    discovered = attempt;
    attempt.catch(() => {
      if (discovered !== attempt) return;
      discovered = undefined;
      retryNotBefore = Date.now() + DISCOVERY_RETRY_COOLDOWN_MS;
    });
  }
  return discovered;
}

/**
 * Begin the flow: the URL to send the browser to, and what to remember until it comes back.
 *
 * Returns both rather than writing the session, so the caller keeps the one place session state is written.
 * `ui_locales` asks IDAM for its Welsh pages when the applicant is reading this service in Welsh.
 */
export async function beginLogin(
  settings: IdamSettings,
  returnTo: string,
  locale: string | undefined,
  isRestart = false
): Promise<{ authorizationUrl: string; flow: AuthFlowState }> {
  const configuration = await idamConfiguration(settings);

  const codeVerifier = client.randomPKCECodeVerifier();
  const codeChallenge = await client.calculatePKCECodeChallenge(codeVerifier);
  const state = client.randomState() + (isRestart ? RESTART_STATE_SUFFIX : "");

  const authorizationUrl = client.buildAuthorizationUrl(configuration, {
    redirect_uri: settings.redirectUri,
    scope: IDAM_SCOPE,
    code_challenge: codeChallenge,
    code_challenge_method: "S256",
    state,
    ui_locales: locale !== undefined && IDAM_LOCALES.has(locale) ? locale : "en"
  });

  return { authorizationUrl: authorizationUrl.href, flow: { codeVerifier, state, returnTo } };
}

/**
 * Complete the flow: exchange the code, then read the citizen from **userinfo**.
 *
 * The `state` and PKCE checks are `openid-client`'s, against the values from this session, so a code obtained in
 * another browser is refused. `fetchUserInfo` checks the userinfo response describes the ID token's `sub`.
 *
 * **The citizen is identified by `uid`, not `sub`** (decision 6): in CFT IDAM `sub` can be the email address, and
 * `uid` is the stable user id pcs-api and pt-api own their citizens' data by. A response without one is refused,
 * since a session for nobody would later own nothing or, worse, everything with an empty owner.
 */
export async function completeLogin(settings: IdamSettings, flow: AuthFlowState, currentUrl: URL): Promise<SignedInCitizen> {
  const configuration = await idamConfiguration(settings);

  const tokens = await client.authorizationCodeGrant(configuration, currentUrl, {
    pkceCodeVerifier: flow.codeVerifier,
    expectedState: flow.state
  });

  // Measured from the token response, before the userinfo round trip, so the session never outlives the token.
  const expiresAt = tokenExpiry(tokens.access_token, tokens.expiresIn());

  const subject = tokens.claims()?.sub;
  if (!subject) throw new Error("IDAM returned no ID token subject");

  const info = await client.fetchUserInfo(configuration, tokens.access_token, subject);
  const uid = typeof info.uid === "string" ? info.uid.trim() : "";
  if (uid === "") throw new Error("IDAM userinfo carried no uid");

  return {
    uid,
    roles: Array.isArray(info.roles) ? info.roles.filter((role): role is string => typeof role === "string") : [],
    accessToken: tokens.access_token,
    idToken: tokens.id_token,
    expiresAt
  };
}

/**
 * When the access token expires, in epoch seconds: IDAM's `expires_in`, else the token's own `exp` (OIDC lets
 * `expires_in` be omitted), else sign-in is refused, because a session must never outlive an access token whose expiry is unknown.
 */
function tokenExpiry(accessToken: string, expiresIn: number | undefined): number {
  const now = Math.floor(Date.now() / 1000);
  if (expiresIn !== undefined) return now + expiresIn;

  try {
    const payload = JSON.parse(Buffer.from(accessToken.split(".")[1] ?? "", "base64url").toString("utf8")) as { exp?: unknown };
    if (typeof payload.exp === "number" && Number.isFinite(payload.exp)) return payload.exp;
  } catch {
    // Not a JWT: the access token is opaque.
  }
  throw new Error("IDAM gave no access token expiry");
}

/**
 * The callback URL as IDAM saw it, which the code exchange validates against.
 *
 * Built from the configured redirect rather than the request's `Host`, which a caller controls and which, behind
 * the ingress, is not the public host anyway.
 */
export function callbackUrl(settings: IdamSettings, originalUrl: string): URL {
  const url = new URL(settings.redirectUri);
  url.search = new URL(originalUrl, settings.redirectUri).search;
  return url;
}

/**
 * IDAM's end-session URL, or undefined when IDAM advertises none or cannot be discovered right now.
 *
 * Asked only after the session has ended here (ADR-0012), so a failure leaves the citizen signed out locally and sent
 * to this service's own page rather than a 500 with the ending half done. The `id_token_hint` says which IDAM session
 * to end; IDAM refuses a post-logout address not registered for the client (idam-access-config#1095).
 */
export async function endSessionUrl(settings: IdamSettings, idToken: string | undefined, postLogoutPath: string): Promise<string | undefined> {
  try {
    const metadata = (await idamConfiguration(settings)).serverMetadata();
    if (!metadata.end_session_endpoint) return undefined;

    const url = new URL(metadata.end_session_endpoint);
    if (idToken) url.searchParams.set("id_token_hint", idToken);
    url.searchParams.set("post_logout_redirect_uri", new URL(postLogoutPath, settings.redirectUri).href);
    return url.href;
  } catch {
    // Fixed text: the error would carry IDAM's response.
    console.warn("IDAM end-session address unavailable; the session was ended locally only");
    return undefined;
  }
}

/**
 * What of an IDAM failure is safe to log: its kind, IDAM's error code and the HTTP status.
 *
 * Never the error object: `openid-client`'s errors carry IDAM's whole response, and console output is collected
 * into Application Insights. `error_description` is left out too, because IDAM may put the user's details in it.
 */
export function describeIdamError(error: unknown): IdamErrorSummary | string {
  if (!(error instanceof Error)) return "non-error thrown";

  const fields = error as Error & { code?: unknown; error?: unknown; status?: unknown };
  const summary: IdamErrorSummary = { name: error.name, message: error.message };
  if (typeof fields.code === "string") summary.code = fields.code;
  if (typeof fields.error === "string") summary.error = fields.error;
  if (typeof fields.status === "number") summary.status = fields.status;
  return summary;
}

function plainHttpPermitted(settings: IdamSettings): boolean {
  return process.env.NODE_ENV !== "production" && new URL(settings.issuerUrl).protocol === "http:";
}

/** What the flow remembers between the redirect out and the callback back. */
export interface AuthFlowState {
  /** PKCE verifier. Never leaves the session; only its S256 challenge goes to IDAM. */
  codeVerifier: string;
  /** IDAM echoes it back, and the callback refuses a mismatch. */
  state: string;
  /** Where the citizen was heading, already checked by `safeReturnTo`. */
  returnTo: string;
}

export interface SignedInCitizen {
  uid: string;
  roles: string[];
  accessToken: string;
  idToken?: string;
  /** When the access token expires, Unix seconds. The session ends then (decision 5). */
  expiresAt: number;
}

export interface IdamErrorSummary {
  name: string;
  message: string;
  code?: string;
  error?: string;
  status?: number;
}
