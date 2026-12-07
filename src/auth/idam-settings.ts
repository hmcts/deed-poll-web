/**
 * The citizen's IDAM client settings (plan `docs/plans/20261201-citizen-sign-in.md`, decision 1).
 *
 * Read from `process.env` on each call rather than through `config`, for the reason
 * `src/api/service-auth-token.ts` gives: `config` resolves its files when first imported, before
 * `getPropertiesVolumeSecrets` has mounted the vault, so a mounted `IDAM_CLIENT_SECRET` would never reach it.
 *
 * The local defaults point at the IDAM simulator deed-poll-admin's `docker-compose.yml` runs on 5556.
 * A deployed pod never falls back to them: `assertDeployedConfiguration` refuses to start without every
 * value set, and that check is `idamConfigurationProblems` below.
 */
const ISSUER_ENV = "IDAM_ISSUER_URL";
const CLIENT_ID_ENV = "IDAM_CLIENT_ID";
const CLIENT_SECRET_ENV = "IDAM_CLIENT_SECRET";
const REDIRECT_URI_ENV = "IDAM_REDIRECT_URI";

/** No `offline_access`: web does not refresh, so the session ends when the access token does (decision 5). */
export const IDAM_SCOPE = "openid profile roles";

const CALLBACK_PATH = "/oauth2/callback";

const LOCAL_DEFAULTS: IdamSettings = {
  issuerUrl: "http://localhost:5556/o",
  clientId: "deed-poll-web",
  clientSecret: "",
  redirectUri: `http://localhost:3000${CALLBACK_PATH}`
};

export function readIdamSettings(env: NodeJS.ProcessEnv = process.env): IdamSettings {
  return {
    issuerUrl: setting(env, ISSUER_ENV) || LOCAL_DEFAULTS.issuerUrl,
    clientId: setting(env, CLIENT_ID_ENV) || LOCAL_DEFAULTS.clientId,
    clientSecret: setting(env, CLIENT_SECRET_ENV) || LOCAL_DEFAULTS.clientSecret,
    redirectUri: setting(env, REDIRECT_URI_ENV) || LOCAL_DEFAULTS.redirectUri
  };
}

/**
 * What stops a deployed pod signing anyone in. Never echoes the secret, and names a URL only by its scheme or
 * host, since the message reaches the deploy output.
 *
 * Each of these fails late and somewhere else if it reaches a running pod: IDAM refuses a `redirect_uri` that
 * is not registered exactly, on its own page after the citizen has signed in, so no request ever reaches this
 * app; an empty secret fails one step later, at the code exchange.
 */
export function idamConfigurationProblems(env: NodeJS.ProcessEnv): string[] {
  const problems: string[] = [];

  const issuer = setting(env, ISSUER_ENV);
  if (issuer === "") problems.push(`${ISSUER_ENV} is not set, so nobody could sign in`);
  else if (!issuer.startsWith("https://")) problems.push(`${ISSUER_ENV} must be https in a deployed environment`);

  if (setting(env, CLIENT_ID_ENV) === "") problems.push(`${CLIENT_ID_ENV} is not set`);

  if (setting(env, CLIENT_SECRET_ENV) === "") {
    problems.push(`${CLIENT_SECRET_ENV} is not set, so every sign-in would fail at the code exchange (vault secret web-idam-client-secret)`);
  }

  const redirect = setting(env, REDIRECT_URI_ENV);
  if (redirect === "") {
    problems.push(`${REDIRECT_URI_ENV} is not set`);
  } else if (!isDeployedCallback(redirect)) {
    problems.push(`${REDIRECT_URI_ENV} must be an https address on this pod's host ending ${CALLBACK_PATH}, not on localhost`);
  }

  return problems;
}

/** Trimmed because a vault secret routinely arrives with a trailing newline, which IDAM would reject as a wrong secret. */
function setting(env: NodeJS.ProcessEnv, name: string): string {
  return env[name]?.trim() ?? "";
}

function isDeployedCallback(value: string): boolean {
  try {
    const url = new URL(value);

    return url.protocol === "https:" && url.hostname !== "localhost" && url.hostname !== "127.0.0.1" && url.pathname === CALLBACK_PATH;
  } catch {
    return false;
  }
}

export interface IdamSettings {
  issuerUrl: string;
  clientId: string;
  clientSecret: string;
  redirectUri: string;
}
