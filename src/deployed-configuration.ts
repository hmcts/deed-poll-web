/**
 * The configuration checks a deployed pod must pass before it serves anybody.
 *
 * Every failure here is one that otherwise surfaces as something else entirely, hours later and to an
 * applicant rather than to us:
 *
 *   - no S2S configuration → every API call answers `auth`, which reads as the API rejecting the applicant
 *   - the API URL still pointing at the local mock → a deployed pod talking to `localhost:3200`, which
 *     nothing is listening on, so the whole journey reports the service as unavailable
 *   - a non-https public URL → the return URL handed to GOV.UK Pay over http, which it refuses
 *   - missing or local IDAM settings → nobody can sign in, and IDAM reports a wrong redirect on its own
 *     page after the citizen has signed in, so nothing reaches this app's logs (`auth/idam-settings.ts`)
 *
 * **Crash rather than serve.** A pod that will not start is visible immediately in the deploy — CNP's
 * readiness probe never passes and the release fails — whereas one that starts and cannot submit an
 * application looks healthy on every dashboard. This is the same trade `src/security/session.ts` already
 * makes for a published session secret.
 *
 * `NODE_ENV` is `production` in **every** deployed environment, including AAT and preview: `Dockerfile`
 * sets it. So "production" here means "deployed", and these checks apply to a preview pod too.
 *
 * What is deliberately NOT checked: `PAYMENT_REDIRECT_ORIGINS`. Plan decision 11 wants absent origins to
 * fail startup, and they cannot yet — the real GOV.UK Pay origins are item 12 of
 * `docs/external-dependencies.md`, owned by the Fees & Pay team, and are still owed. Refusing to boot
 * without them would take the service down to protect a payment leg that cannot work anyway.
 * `payment-origins.ts` refuses every hand-over instead, and throws on a value that is set and unusable.
 */
import { readServiceAuthConfig } from "./api/service-auth-token.js";
import { idamConfigurationProblems } from "./auth/idam-settings.js";

/** The mock's address, and the default `src/api/deed-poll-api.ts` falls back to. */
const LOCAL_MOCK_URL = "localhost:3200";

/**
 * Check this pod's configuration, and throw if it cannot serve.
 *
 * Collects every problem before throwing rather than failing on the first: a deploy that reports three
 * missing variables one restart at a time costs three deploys to diagnose.
 */
export function assertDeployedConfiguration(env: NodeJS.ProcessEnv = process.env): void {
  if (env.NODE_ENV !== "production") return;

  const problems: string[] = [];

  const apiUrl = env.DEED_POLL_API_URL?.trim() ?? "";
  if (apiUrl === "") {
    problems.push("DEED_POLL_API_URL is not set, so this pod would call the in-memory mock's address");
  } else if (apiUrl.includes(LOCAL_MOCK_URL)) {
    problems.push(`DEED_POLL_API_URL still points at the local mock (${LOCAL_MOCK_URL})`);
  }

  // Delegated rather than repeated. `readServiceAuthConfig` throws on partial or malformed configuration
  // and answers null when there is none at all; only the second case is this function's to report.
  try {
    if (readServiceAuthConfig(env) === null) {
      problems.push("S2S is not configured (S2S_URL, S2S_MICROSERVICE and S2S_SECRET), so no API call could be authenticated");
    }
  } catch (error) {
    problems.push(error instanceof Error ? error.message : "S2S configuration is invalid");
  }

  const publicUrl = env.WEB_PUBLIC_URL?.trim() ?? "";
  if (publicUrl === "") {
    // Not fatal on its own — `return-url.ts` derives an origin from `X-Forwarded-*` — but a
    // caller-supplied `Host` then decides where a paying applicant comes back to, and both values
    // templates set it, so an unset value means the chart has been changed by mistake.
    problems.push("WEB_PUBLIC_URL is not set, so the payment return origin would come from a request header");
  } else if (!publicUrl.startsWith("https://")) {
    problems.push(`WEB_PUBLIC_URL must be https in a deployed environment, not ${schemeOf(publicUrl)}`);
  }

  problems.push(...idamConfigurationProblems(env));

  if (problems.length > 0) {
    throw new Error(`This pod is not configured to run in a deployed environment:\n  - ${problems.join("\n  - ")}`);
  }
}

/** The scheme alone, for a message that names the fault without echoing a whole configured URL. */
function schemeOf(url: string): string {
  const scheme = url.split("://")[0];

  return scheme !== undefined && scheme !== url ? `${scheme}://` : "a value with no scheme";
}
