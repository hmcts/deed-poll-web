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
 *
 * A 400's field NAMES are written, because they are the only record of why the api refused: on 2026-12-13 a paid
 * demo application's submit was refused and neither service said which answer. A name is a journey field or a key
 * this app saved (`ajnewname_text_3`, `answers.x`, `citizenship.section`), never something the citizen typed, and one
 * that does not look like a key is written as `?` rather than trusted.
 */
import type { ApiErrorKind, ApiFailure } from "@hmcts/deed-poll-api-client";

/** Ordinary answers a page handles as part of the journey, which would only be noise in the log. */
const EXPECTED: ReadonlySet<ApiErrorKind> = new Set(["not-found", "conflict", "unauthorized", "payment-required", "too-large"]);

/** Kinds whose message the adapter composes itself rather than copying from a response body. */
const OWN_MESSAGE: ReadonlySet<ApiErrorKind> = new Set(["invalid-response", "timeout"]);

/** A key as the api and this app name fields: letters, digits and `_ . -`. Anything else is not written. */
const FIELD_NAME = /^[A-Za-z0-9_.-]{1,64}$/;

/** Enough to name every refusal of one application, and a bound on a line a broken body could otherwise grow. */
const MAX_FIELDS = 25;

const ID_SEGMENT = /\/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?![0-9a-f-])/gi;

/**
 * The segment after `applications/` or `documents/`, whatever it looks like: `openapi.yaml` types both ids as a plain
 * string, required only to be unguessable, so a UUID's shape alone would let any other format into the log.
 */
const NAMED_ID_SEGMENT = /\/(applications|documents)\/[^/\s?#]+/g;

export function logApiFailure({ method, path, error }: ApiFailure): void {
  if (EXPECTED.has(error.kind)) return;

  const status = error.status === undefined ? "" : ` (${error.status})`;
  // `unavailable` without a status is a connection the adapter could not make, whose message is its own fixed text.
  const ownMessage = OWN_MESSAGE.has(error.kind) || (error.kind === "unavailable" && error.status === undefined);
  const detail = ownMessage ? `: ${withoutIds(error.message)}` : refusedFields(error.fieldErrors);

  console.error(`deed-poll-api ${method} ${withoutIds(path)} failed: ${error.kind}${status}${detail}`);
}

function refusedFields(fieldErrors: ApiFailure["error"]["fieldErrors"]): string {
  if (!fieldErrors?.length) return "";

  const names = [...new Set(fieldErrors.map(({ field }) => (FIELD_NAME.test(field) ? field : "?")))];
  const shown = names.slice(0, MAX_FIELDS);
  const more = names.length > shown.length ? ` and ${names.length - shown.length} more` : "";

  return `: fields ${shown.join(", ")}${more}`;
}

/** A draft's or a file's id in a URL is an unguessable key to the citizen's data, so it is not put in a log either. */
function withoutIds(text: string): string {
  return text.replace(NAMED_ID_SEGMENT, "/$1/{id}").replace(ID_SEGMENT, "/{id}");
}
