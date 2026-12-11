/**
 * Logs a failed `deed-poll-api` call, as the adapter's `onFailure`.
 *
 * Without it most failures reach the citizen as a page and nothing reaches a log: on 2026-12-11 the api stopped sending
 * a draft's `updated_at`, every first page answered "the service is unavailable", and both services' logs were empty.
 *
 * What is written is chosen so that no applicant data can be. The kind, the method and the path, with ids replaced, and
 * the status. The message only where the adapter wrote it itself (a body that broke the contract names its field paths,
 * never their values; a timeout or a refused connection is fixed text). A message taken from an api refusal's body is
 * never written: a 400's names the fields the citizen answered.
 */
import type { ApiErrorKind, ApiFailure } from "@hmcts/deed-poll-api-client";

/** Ordinary answers a page handles as part of the journey, which would only be noise in the log. */
const EXPECTED: ReadonlySet<ApiErrorKind> = new Set(["not-found", "conflict", "unauthorized", "payment-required", "too-large"]);

/** Kinds whose message the adapter composes itself rather than copying from a response body. */
const OWN_MESSAGE: ReadonlySet<ApiErrorKind> = new Set(["invalid-response", "timeout"]);

const ID_SEGMENT = /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f-])/gi;

export function logApiFailure({ method, path, error }: ApiFailure): void {
  if (EXPECTED.has(error.kind)) return;

  const status = error.status === undefined ? "" : ` (${error.status})`;
  // `unavailable` without a status is a connection the adapter could not make, whose message is its own fixed text.
  const ownMessage = OWN_MESSAGE.has(error.kind) || (error.kind === "unavailable" && error.status === undefined);
  const detail = ownMessage ? `: ${withoutIds(error.message)}` : "";

  console.error(`deed-poll-api ${method} ${withoutIds(path)} failed: ${error.kind}${status}${detail}`);
}

/** A draft's id in a URL is an unguessable key to the citizen's answers, so it is not put in a log either. */
function withoutIds(text: string): string {
  return text.replace(ID_SEGMENT, "/{id}");
}
