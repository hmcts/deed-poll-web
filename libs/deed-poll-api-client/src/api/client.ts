/**
 * The only module in this repo that knows `deed-poll-api` exists.
 *
 * Plain functions over `fetch`, per docs/plans/01-walking-skeleton.md decision 2. Everything above
 * this line deals in journey answers, a payment's state and a reference; nothing above it sees an
 * HTTP status or a wire key. When the API's shape changes, this file changes.
 *
 * NOTHING HERE THROWS ON A FAILED CALL. Every function returns `ApiResult`, a discriminated union the
 * caller branches on, because the interesting failures are ordinary journey states rather than
 * exceptions: a rejected submission is a page with an error summary, an unreachable API is a "try
 * again shortly" page, a 402 on submit is a payment that has not been taken. Only
 * a programming error (a bad base URL) throws, and that is what the error-handling middleware is for
 * — try/catch in every route is exactly what this shape exists to avoid.
 *
 * No logging, deliberately: request bodies are the applicant's name, address and date of birth, and
 * the no-PII-in-logs rule has no exception for debugging an integration.
 */
import { randomUUID } from "node:crypto";
import { z } from "zod";
import {
  APPLICATION_STATUSES,
  WIRE_SCHEMAS,
  type WireApplicationSummary,
  type WireCitizenDocument,
  type WireConflictCode,
  type WireDocumentErrorCode,
  type WireDraft,
  type WirePaymentResponse,
  type WirePaymentState
} from "./wire.js";

/**
 * Ten seconds. Long enough for the API to talk to GOV.UK Pay, short enough that an applicant is not
 * left on a blank page: without an explicit signal `fetch` waits on the OS, which can be minutes.
 */
export const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * The citizen's saved applications. Each call carries the citizen's own access token as well as this
 * service's S2S token: the api owns a draft by the token's `uid`, so nothing here ever names a user.
 */

/** Start a draft with its first page. The api answers 409 `TOO_MANY_DRAFTS` when the citizen has three open. */
export async function createDraft(content: DraftContent, accessToken: string, config: ApiConfig): Promise<ApiResult<Draft>> {
  const result = await request(
    config,
    "POST",
    "/citizen/applications",
    WIRE_SCHEMAS.Draft,
    {
      answers: content.answers,
      progress: content.progress,
      citizenship: content.citizenship
    },
    accessToken
  );

  return mapResult(result, toDraft);
}

/**
 * The caller's applications, newest first, in the api's order. Without `include` its unexpired drafts only; with
 * `include: "submitted"` its submitted applications too, each with the status the api computed for it.
 */
export async function listApplications(accessToken: string, config: ApiConfig, options: ListOptions = {}): Promise<ApiResult<ApplicationSummary[]>> {
  const query = options.include === undefined ? "" : `?include=${encodeURIComponent(options.include)}`;
  const result = await request(config, "GET", `/citizen/applications${query}`, z.array(WIRE_SCHEMAS.ApplicationSummary), undefined, accessToken);

  return mapResult(result, (applications) => applications.map(toApplicationSummary));
}

/** Read one draft. Another citizen's, an expired one and an unknown one are all `not-found`. */
export async function getDraft(id: string, accessToken: string, config: ApiConfig): Promise<ApiResult<Draft>> {
  const result = await request(config, "GET", `/citizen/applications/${encodeURIComponent(id)}`, WIRE_SCHEMAS.Draft, undefined, accessToken);

  return mapResult(result, toDraft);
}

/**
 * Save one page. `save.revision` is the draft's current one, and a stale one is a `conflict` with code
 * `STALE_REVISION` that saved nothing. Answers merge: a `null` value removes that field.
 */
export async function saveDraft(id: string, save: DraftSave, accessToken: string, config: ApiConfig): Promise<ApiResult<Draft>> {
  const result = await request(
    config,
    "PATCH",
    `/citizen/applications/${encodeURIComponent(id)}`,
    WIRE_SCHEMAS.Draft,
    {
      revision: save.revision,
      answers: save.answers,
      progress: save.progress,
      citizenship: save.citizenship
    },
    accessToken
  );

  return mapResult(result, toDraft);
}

/** Delete a draft. One that may hold money is a `conflict` with code `HOLDS_PAYMENT`, and nothing is deleted. */
export async function deleteDraft(id: string, accessToken: string, config: ApiConfig): Promise<ApiResult<undefined>> {
  return request(config, "DELETE", `/citizen/applications/${encodeURIComponent(id)}`, z.undefined(), undefined, accessToken);
}

/**
 * Start a payment, or resume the one in progress. No body: the api holds the fee and its own return URL, which
 * appends `/{id}`.
 *
 * `nextUrl` is where to send the browser, present while the payment can still be paid. A paid draft answers
 * `state` success and no `nextUrl`. Only a payment that ended unpaid is replaced, so a second call is never a
 * second charge.
 */
export async function startPayment(id: string, accessToken: string, config: ApiConfig): Promise<ApiResult<Payment>> {
  const result = await request(config, "POST", `/citizen/applications/${encodeURIComponent(id)}/payment`, WIRE_SCHEMAS.PaymentResponse, undefined, accessToken);

  return mapResult(result, toPayment);
}

/**
 * Ask what happened to the draft's payment. A draft with none is `not_started`, not a 404: `not-found` is
 * another citizen's, an expired, a submitted or an unknown draft.
 */
export async function paymentStatus(id: string, accessToken: string, config: ApiConfig): Promise<ApiResult<Payment>> {
  const result = await request(config, "GET", `/citizen/applications/${encodeURIComponent(id)}/payment`, WIRE_SCHEMAS.PaymentResponse, undefined, accessToken);

  return mapResult(result, toPayment);
}

/**
 * Submit a paid draft, and get the citizen-facing reference.
 *
 * The api checks the payment itself and answers `payment-required` without one. A draft already submitted
 * answers with the same reference and creates nothing, which is how a reference whose response was lost is
 * read back.
 */
export async function submitApplication(id: string, accessToken: string, config: ApiConfig): Promise<ApiResult<SubmittedApplication>> {
  // `.required()` because the spec's schema is also its error bodies' and so requires nothing, but a success
  // without a reference must not reach a confirmation page.
  const result = await request(
    config,
    "POST",
    `/citizen/applications/${encodeURIComponent(id)}/submit`,
    WIRE_SCHEMAS.SubmitApplicationResponse.required(),
    undefined,
    accessToken
  );

  return mapResult(result, (wire) => ({ reference: wire.reference }));
}

/**
 * Store one file on a draft, as it is attached.
 *
 * One call per file, matching the no-JavaScript add-another-file round trip. The bytes are never kept here: this
 * app has no store, and a 7MB buffer in a session is not one. Each call carries a fresh `Idempotency-Key`, and
 * nothing here retries, so a key is never reused and the api's `OPERATION_REUSED` cannot be earned by this app.
 *
 * A refusal is a failure whose `code` says why: `validation` with `DOCUMENT_TYPE`, `DOCUMENT_TOO_LARGE`,
 * `DOCUMENT_CONTENT` or `DOCUMENT_EMPTY`, a `conflict` with a `DOCUMENT_LIMIT_*` or `DOCUMENT_CAPACITY`, or
 * `unavailable` with `DOCUMENT_UPLOAD_UNAVAILABLE` where uploads are switched off.
 */
export async function uploadDocument(id: string, upload: DocumentUpload, accessToken: string, config: ApiConfig): Promise<ApiResult<CitizenDocument>> {
  const form = new FormData();
  form.append("field", upload.field);
  form.append("file", new Blob([upload.bytes as Uint8Array<ArrayBuffer>], { type: upload.mimeType }), upload.name);

  const result = await request(config, "POST", `/citizen/applications/${encodeURIComponent(id)}/documents`, WIRE_SCHEMAS.CitizenDocument, form, accessToken, {
    "Idempotency-Key": randomUUID()
  });

  return mapResult(result, toCitizenDocument);
}

/** The files on a draft, oldest first: the api's list is the truth about what a draft holds. */
export async function listDocuments(id: string, accessToken: string, config: ApiConfig): Promise<ApiResult<CitizenDocument[]>> {
  const result = await request(
    config,
    "GET",
    `/citizen/applications/${encodeURIComponent(id)}/documents`,
    z.array(WIRE_SCHEMAS.CitizenDocument),
    undefined,
    accessToken
  );

  return mapResult(result, (documents) => documents.map(toCitizenDocument));
}

/** Remove one file. A file already removed answers success again; `not-found` is one never on the draft, or no draft. */
export async function deleteDocument(id: string, documentId: string, accessToken: string, config: ApiConfig): Promise<ApiResult<undefined>> {
  return request(
    config,
    "DELETE",
    `/citizen/applications/${encodeURIComponent(id)}/documents/${encodeURIComponent(documentId)}`,
    z.undefined(),
    undefined,
    accessToken
  );
}

/**
 * One HTTP call: send, classify the outcome, parse the body.
 *
 * `schema` is what makes a malformed success distinguishable from a real one. Without it a response
 * missing `reference` would reach a confirmation panel as the string "undefined", which is the sort
 * of defect that only shows up in production.
 */
async function request<S extends z.ZodType>(
  config: ApiConfig,
  method: string,
  path: string,
  schema: S,
  body?: unknown,
  accessToken?: string,
  extraHeaders: Record<string, string> = {}
): Promise<ApiResult<z.infer<S>>> {
  const result = await send(config, method, path, schema, body, accessToken, extraHeaders);
  if (!result.ok) report(config, { method, path, error: result.error });
  return result;
}

/**
 * Tell the consumer's `onFailure`, if it has one, and never let it change the answer: the adapter does not throw, so
 * a hook that does is swallowed rather than turning a failed call into an exception the page never expected.
 */
function report(config: ApiConfig, failure: ApiFailure): void {
  try {
    config.onFailure?.(failure);
  } catch {
    // Deliberately nothing: see above.
  }
}

async function send<S extends z.ZodType>(
  config: ApiConfig,
  method: string,
  path: string,
  schema: S,
  body: unknown,
  accessToken: string | undefined,
  extraHeaders: Record<string, string>
): Promise<ApiResult<z.infer<S>>> {
  const url = `${withoutTrailingSlashes(config.baseUrl)}${path}`;
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = { accept: "application/json", ...extraHeaders };

  // Let fetch set the multipart content-type: it has to append the boundary it generated, and
  // setting the header by hand produces a body no server can parse.
  if (body !== undefined && !isForm) headers["content-type"] = "application/json";

  if (config.getServiceToken) {
    const leased = await config.getServiceToken();
    // A token that could not be minted stops the call rather than sending it unauthenticated: a
    // deliberate 401 from the API is indistinguishable in the logs from the API rejecting the
    // applicant, and `auth` says which end failed.
    if (!leased.ok) return { ok: false, error: leased.error };
    // The bare token, with no `Bearer ` prefix — openapi.yaml declares an `apiKey` header and that is
    // what every other CFT caller sends. Adding a prefix here earns a 401 on every operation.
    headers.ServiceAuthorization = leased.token;
  }

  // Only the citizen operations carry one. Its presence is also what makes a 401 the citizen's session
  // rather than this service's token — see `failureFromResponse`.
  if (accessToken !== undefined) headers.Authorization = `Bearer ${accessToken}`;

  let response: Response;

  try {
    let requestBody: BodyInit | undefined;
    if (body !== undefined) requestBody = isForm ? body : JSON.stringify(body);
    response = await fetch(url, {
      method,
      headers,
      body: requestBody,
      signal: AbortSignal.timeout(config.timeoutMs ?? DEFAULT_TIMEOUT_MS)
    });
  } catch (error) {
    return { ok: false, error: transportError(error) };
  }

  if (!response.ok) return { ok: false, error: await failureFromResponse(response, accessToken !== undefined) };

  let payload: unknown;
  try {
    payload = response.status === 204 ? undefined : await readJson(response);
  } catch {
    return { ok: false, error: { kind: "invalid-response", status: response.status, message: `${method} ${path} returned a body that is not JSON` } };
  }

  const parsed = schema.safeParse(payload);
  if (!parsed.success) {
    // The issue PATHS, never the values: a rejected body is the applicant's answers coming back.
    const fields = parsed.error.issues.map((issue) => issue.path.join(".")).join(", ");
    return { ok: false, error: { kind: "invalid-response", status: response.status, message: `${method} ${path} returned an unexpected shape (${fields})` } };
  }

  return { ok: true, data: parsed.data };
}

/**
 * A call that never got an answer.
 *
 * A timeout is separated from a refused connection because they mean different things operationally
 * — one is a slow dependency, the other is a service that is down — even though both show the
 * applicant the same page.
 */
function transportError(error: unknown): ApiError {
  const name = error instanceof Error ? error.name : "";
  if (name === "TimeoutError" || name === "AbortError") {
    return { kind: "timeout", message: "deed-poll-api did not respond in time" };
  }

  return { kind: "unavailable", message: "deed-poll-api could not be reached" };
}

/** Classify a non-2xx by status, and pick up field errors when the body carries them. */
async function failureFromResponse(response: Response, hasCitizenBearer: boolean): Promise<ApiError> {
  const payload = await readJsonOrNull(response);
  const message = failureMessage(payload) ?? `deed-poll-api answered ${response.status}`;
  const refused = documentCode(payload);

  if (response.status === 400 || response.status === 422) {
    const validation = WIRE_SCHEMAS.ValidationProblem.safeParse(payload);
    if (validation.success) return { kind: "validation", status: response.status, message, fieldErrors: validation.data.errors };

    const refusal = WIRE_SCHEMAS.DraftRefusal.safeParse(payload);
    const fieldErrors = refusal.success ? Object.entries(refusal.data.fieldErrors ?? {}).map(([field, text]) => ({ field, message: text })) : [];
    return { kind: "validation", status: response.status, message, fieldErrors, ...refused };
  }

  // On a citizen operation the api answers 401 for a missing, expired or foreign bearer and for a bad S2S
  // token alike, so it is read as the citizen's session being over: the one reading with a page to show.
  // A 403 is only ever about this service, and an operation with no bearer has no citizen to blame.
  if (response.status === 401 && hasCitizenBearer) return { kind: "unauthorized", status: 401, message };
  if (response.status === 401 || response.status === 403) return { kind: "auth", status: response.status, message };

  if (response.status === 402) return { kind: "payment-required", status: 402, message };
  if (response.status === 404) return { kind: "not-found", status: response.status, message };
  if (response.status === 413) return { kind: "too-large", status: response.status, message };

  if (response.status === 409) {
    const conflict = WIRE_SCHEMAS.DraftConflict.safeParse(payload);
    return { kind: "conflict", status: response.status, message, ...(conflict.success ? { code: conflict.data.code } : refused) };
  }

  // 408 and 429 sit with the 5xxs: all of them are "come back shortly", not "your answers are wrong".
  if (response.status === 408 || response.status === 429 || response.status >= 500) {
    return { kind: "unavailable", status: response.status, message, ...refused };
  }

  return { kind: "unknown", status: response.status, message };
}

/** A document refusal's `code`, spread into the failure, or nothing when the body carries none. */
function documentCode(payload: unknown): { code?: WireDocumentErrorCode } {
  const refusal = WIRE_SCHEMAS.DocumentError.safeParse(payload);

  return refusal.success && refusal.data.code !== undefined ? { code: refusal.data.code } : {};
}

/** The drafts' `Problem` says `message`; the payment and submit operations' `ApiError` says `error`. */
function failureMessage(payload: unknown): string | undefined {
  const problem = WIRE_SCHEMAS.Problem.safeParse(payload);
  if (problem.success) return problem.data.message;

  const apiError = WIRE_SCHEMAS.ApiError.safeParse(payload);
  return apiError.success ? apiError.data.error : undefined;
}

/** A failure body is best-effort — an unavailable API often answers with a proxy's HTML. */
/** A success with no body at all (a 200 where 204 was expected) is `undefined`, not malformed JSON. */
async function readJson(response: Response): Promise<unknown> {
  const text = await response.text();
  return text === "" ? undefined : JSON.parse(text);
}

async function readJsonOrNull(response: Response): Promise<unknown> {
  try {
    return await response.json();
  } catch {
    return null;
  }
}

/** Apply a wire → domain mapping to a successful result, leaving failures untouched. */
function mapResult<W, T>(result: ApiResult<W>, map: (wire: W) => T): ApiResult<T> {
  return result.ok ? { ok: true, data: map(result.data) } : result;
}

function toDraft(wire: WireDraft): Draft {
  return {
    id: wire.id,
    answers: wire.answers,
    progress: wire.progress,
    citizenship: wire.citizenship,
    revision: wire.revision,
    createdAt: wire.created_at,
    updatedAt: wire.updated_at,
    expiresAt: wire.expires_at
  };
}

function toApplicationSummary(wire: WireApplicationSummary): ApplicationSummary {
  return {
    id: wire.id,
    kind: wire.kind ?? null,
    title: wire.title ?? null,
    status: isKnownStatus(wire.status) ? wire.status : null,
    action: wire.action,
    startedAt: wire.started_at ?? null,
    updatedAt: wire.updated_at ?? null,
    expiresAt: wire.expires_at ?? null,
    submittedAt: wire.submitted_at ?? null,
    reference: wire.reference ?? null,
    isDeletable: wire.deletable,
    isPaid: wire.paid,
    nextStep: wire.next_step ? { usualDays: wire.next_step.usual_days, isLongerThanUsual: wire.next_step.longer_than_usual } : null
  };
}

function isKnownStatus(status: string): status is ApplicationStatus {
  return (APPLICATION_STATUSES as readonly string[]).includes(status);
}

function toPayment(wire: WirePaymentResponse): Payment {
  return { state: wire.state, nextUrl: wire.nextUrl ?? null, amountPence: wire.amountPence ?? null };
}

function toCitizenDocument(wire: WireCitizenDocument): CitizenDocument {
  return { id: wire.id, field: wire.field, name: wire.name, mimeType: wire.mime_type, sizeBytes: wire.size_bytes };
}

function withoutTrailingSlashes(value: string): string {
  let end = value.length;
  while (end > 0 && value[end - 1] === "/") end--;
  return value.slice(0, end);
}

/** Where the API is and how long to wait for it. Supplied by the app's config, never read from here. */
export interface ApiConfig {
  baseUrl: string;
  timeoutMs?: number;
  /**
   * Mints the `ServiceAuthorization` token every operation requires.
   *
   * Injected rather than built here, because this package is reusable and a library that reads
   * `process.env` decides deployment policy for its consumer. Left undefined only against the
   * in-memory mock, which does not enforce the header — the app fails startup instead of quietly
   * omitting it in a deployed environment.
   */
  getServiceToken?: ServiceTokenProvider;
  /**
   * Told of every call that ends in an `ApiError`, so the consumer can log it. Injected for the same reason as
   * `getServiceToken`: where logs go is the app's decision. Without it a failure is visible only in what the page shows,
   * and an `invalid-response` reads as "the service is unavailable" with nothing in any log (2026-12-11: the api
   * stopped sending `updated_at` on a draft, and no citizen could save a page). Never throws into a call.
   */
  onFailure?: (failure: ApiFailure) => void;
}

/** A failed call, as `ApiConfig.onFailure` is told of it. `path` is the request path, ids included. */
export interface ApiFailure {
  method: string;
  path: string;
  error: ApiError;
}

/**
 * Supplies a service-to-service token, cached and refreshed at the provider's discretion.
 *
 * Async because a token is leased over HTTP and cannot be held as a static value. Returns a result
 * rather than throwing, for the same reason the adapter does: a provider that cannot reach
 * `service-auth-provider-api` is an operational state a page renders as copy.
 */
export type ServiceTokenProvider = () => Promise<ServiceTokenResult>;

export type ServiceTokenResult = { ok: true; token: string } | { ok: false; error: ApiError };

/** Success or a classified failure. Never a thrown error — see the note at the head of the file. */
export type ApiResult<T> = { ok: true; data: T } | { ok: false; error: ApiError };

/**
 * What went wrong, in terms a caller can branch on.
 *
 * - `validation` — the API rejected the content; `fieldErrors` map onto an error summary
 * - `not-found` — no such draft, or not this citizen's
 * - `conflict` — a draft operation's `STALE_REVISION` or `TOO_MANY_DRAFTS`, submit's `STALE_REVISION` or
 *   `PAYMENT_ALREADY_USED`, delete's `HOLDS_PAYMENT`, or an upload's `DOCUMENT_LIMIT_*`, `DOCUMENT_CAPACITY` or
 *   `OPERATION_REUSED`; `code` says which
 * - `payment-required` — submit found no acceptable payment. The api does not say why: ask `paymentStatus`
 * - `unavailable` / `timeout` — nobody's fault; try again shortly
 * - `invalid-response` — a 2xx whose body does not match the contract. A bug at one end or the other,
 *   and worth distinguishing from `unavailable` so it is not dismissed as a blip
 * - `unauthorized` — a citizen operation answered 401: the citizen's bearer is missing, expired or not ours,
 *   so their session is over (it cannot be told from a bad S2S token, which is `auth` on every other path)
 * - `too-large` — the answers exceed the api's 64 KiB limit
 * - `auth` — **this service** could not authenticate itself: no token could be leased, or the API
 *   rejected the one it was given. Separate from `unavailable` because the API may be perfectly
 *   healthy, and separate from `validation` because nothing is wrong with the applicant's answers.
 *   It is the one kind that usually means a deployment or registration fault rather than a blip
 * - `unknown` — a status the contract does not describe
 */
export interface ApiError {
  kind: ApiErrorKind;
  status?: number;
  /**
   * For developers and logs. Never rendered: pages carry their own Welsh and English copy.
   *
   * Never carries token material, a TOTP or a secret, even for an `auth` failure — the whole value of
   * a log line is lost if it cannot be pasted into a ticket.
   */
  message: string;
  fieldErrors?: readonly ApiFieldError[];
  /** On a `conflict`: which kind. On a refused or unavailable upload: the api's reason. */
  code?: ApiErrorCode;
}

export type ApiErrorCode = WireConflictCode | WireDocumentErrorCode;

export type ApiErrorKind =
  | "validation"
  | "not-found"
  | "conflict"
  | "payment-required"
  | "unauthorized"
  | "too-large"
  | "unavailable"
  | "timeout"
  | "invalid-response"
  | "auth"
  | "unknown";

export interface ApiFieldError {
  /** Spec field name, so an error summary can link to the input that caused it. */
  field: string;
  message: string;
}

/**
 * Journey answers keyed by spec field name, structurally the journey lib's `Answers`.
 *
 * Restated rather than imported so the adapter does not depend on the journey engine: the API stores
 * what was answered, and "what an answer is" is the only thing the two ends need to agree on.
 */
export type ApplicationAnswers = Record<string, string | string[] | Record<string, string>>;

export interface Citizenship {
  section: string | null;
  provenance: "derived" | "derived-confirmed" | "applicant-asserted" | "caseworker-determined" | "awaiting-caseworker";
}

export type AnswerValue = string | string[] | Record<string, string>;

/** What the first save of a draft carries. */
export interface DraftContent {
  answers?: ApplicationAnswers;
  /** The page names visited. */
  progress?: string[];
  citizenship?: Citizenship | null;
}

/** One page's save. `answers` merges: `null` removes a field the page offered and the citizen left blank. */
export interface DraftSave {
  /** The draft's current revision. */
  revision: number;
  answers?: Record<string, AnswerValue | null>;
  progress?: string[];
  /** `null` clears it. */
  citizenship?: Citizenship | null;
}

export interface Draft {
  id: string;
  answers: ApplicationAnswers;
  progress: string[];
  citizenship: Citizenship | null;
  revision: number;
  createdAt: string;
  updatedAt: string;
  /** When the api deletes it. */
  expiresAt: string;
}

export interface ListOptions {
  /** `submitted` adds the caller's submitted applications to its drafts. */
  include?: "submitted";
}

/**
 * One of the citizen's applications, a draft or a submitted one. Everything about its status is the api's answer:
 * this app renders it and decides nothing.
 */
export interface ApplicationSummary {
  id: string;
  kind: "adult" | "minor" | null;
  /** The new name, or null before one is given. */
  title: string | null;
  /** Null for a status this app does not know, which is shown without a tag rather than refused. */
  status: ApplicationStatus | null;
  /** `CONTINUE` for a draft, `NONE` once submitted. */
  action: "CONTINUE" | "NONE";
  startedAt: string | null;
  /** Null once submitted. */
  updatedAt: string | null;
  /** When the api deletes the draft; null once submitted. */
  expiresAt: string | null;
  submittedAt: string | null;
  /** Null for a draft. */
  reference: string | null;
  /** Whether a delete may be offered. A delete may still be refused `HOLDS_PAYMENT`. */
  isDeletable: boolean;
  /** A display hint from the api's stored payment status, never evidence of payment. */
  isPaid: boolean;
  /** How long the step it waits at the court for usually takes; null for a draft and whenever the api has no figure. */
  nextStep: NextStep | null;
}

/** The api's answer, rendered as it is: this app does no date arithmetic and no rounding. */
export interface NextStep {
  /** Whole calendar days, at least 1. */
  usualDays: number;
  /** When true the line gives no number. */
  isLongerThanUsual: boolean;
}

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface SubmittedApplication {
  reference: string;
}

/** A draft's payment. `nextUrl` is never logged or stored: only redirected to. */
export interface Payment {
  state: PaymentState;
  nextUrl: string | null;
  /** Pence, frozen onto the payment when it started; null with none. */
  amountPence: number | null;
}

/** GOV.UK Pay's `state.status` as the api reports it, or `not_started`. Only `success` means the money was taken. */
export type PaymentState = WirePaymentState;

/** One file to store. `field` is the upload question it answers. */
export interface DocumentUpload {
  field: string;
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

/** A file the api holds on a draft. `id` is its document id, which is what makes a held file evidence. */
export interface CitizenDocument {
  id: string;
  field: string;
  name: string;
  mimeType: string;
  sizeBytes: number;
}
