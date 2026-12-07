/**
 * The only module in this repo that knows `deed-poll-api` exists.
 *
 * Plain functions over `fetch`, per docs/plans/01-walking-skeleton.md decision 2. Everything above
 * this line deals in journey answers, a fee to display and a payment status; nothing above it sees a
 * URL, an HTTP status or a snake_case key. When the API's shape changes, this file changes.
 *
 * NOTHING HERE THROWS ON A FAILED CALL. Every function returns `ApiResult`, a discriminated union the
 * caller branches on, because the interesting failures are ordinary journey states rather than
 * exceptions: a rejected submission is a page with an error summary, an unreachable API is a "try
 * again shortly" page, a 404 on payment status is an applicant who never reached the card page. Only
 * a programming error (a bad base URL) throws, and that is what the error-handling middleware is for
 * — try/catch in every route is exactly what this shape exists to avoid.
 *
 * No logging, deliberately: request bodies are the applicant's name, address and date of birth, and
 * the no-PII-in-logs rule has no exception for debugging an integration.
 */
import { z } from "zod";
import {
  WIRE_SCHEMAS,
  type WireApplication,
  type WireCreatedPayment,
  type WireDocument,
  type WireDraft,
  type WireDraftSummary,
  type WireFee,
  type WirePaymentStatus,
  type WirePaymentStatusValue,
  type WireSubmittedApplication
} from "./wire.js";

/**
 * Ten seconds. Long enough for the API to talk to Fees & Pay, short enough that an applicant is not
 * left on a blank page: without an explicit signal `fetch` waits on the OS, which can be minutes.
 */
export const DEFAULT_TIMEOUT_MS = 10_000;

/**
 * The citizen's saved applications. Each call carries the citizen's own access token as well as this
 * service's S2S token: the api owns a draft by the token's `uid`, so nothing here ever names a user.
 */

/** Start a draft with its first page. The api answers 409 `TOO_MANY_DRAFTS` at ten. */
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

/** The caller's unexpired drafts, newest first. */
export async function listDrafts(accessToken: string, config: ApiConfig): Promise<ApiResult<DraftSummary[]>> {
  const result = await request(config, "GET", "/citizen/applications", z.array(WIRE_SCHEMAS.DraftSummary), undefined, accessToken);

  return mapResult(result, (drafts) => drafts.map(toDraftSummary));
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

/** Delete a draft. */
export async function deleteDraft(id: string, accessToken: string, config: ApiConfig): Promise<ApiResult<undefined>> {
  return request(config, "DELETE", `/citizen/applications/${encodeURIComponent(id)}`, z.undefined(), undefined, accessToken);
}

/**
 * Read an application's reference and status back, for the submit and payment legs.
 *
 * A draft is read with `getDraft`, which carries neither.
 */
export async function getApplication(id: string, config: ApiConfig): Promise<ApiResult<Application>> {
  const result = await request(config, "GET", `/applications/${encodeURIComponent(id)}`, WIRE_SCHEMAS.Application);

  return mapResult(result, toApplication);
}

/**
 * Submit, and get the citizen-facing reference.
 *
 * A second submit of the same application answers `conflict` rather than allocating a second
 * reference. The caller still guards locally — a conflict here means the guard was bypassed.
 */
export async function submitApplication(id: string, config: ApiConfig): Promise<ApiResult<SubmittedApplication>> {
  const result = await request(config, "POST", `/applications/${encodeURIComponent(id)}/submit`, WIRE_SCHEMAS.SubmittedApplication);

  return mapResult(result, toSubmittedApplication);
}

/** The fee to display. Resolved by the API — no amount or fee code lives in this repo. */
export async function getFee(id: string, config: ApiConfig): Promise<ApiResult<Fee>> {
  const result = await request(config, "GET", `/applications/${encodeURIComponent(id)}/fee`, WIRE_SCHEMAS.Fee);

  return mapResult(result, toFee);
}

/**
 * Start a card payment and get the URL to redirect the browser to.
 *
 * `returnUrl` is where the card page sends the applicant back. It carries no reference and no amount:
 * only `getPaymentStatus` is trusted about what was paid.
 */
export async function createPayment(id: string, returnUrl: string, config: ApiConfig): Promise<ApiResult<CreatedPayment>> {
  const result = await request(config, "POST", `/applications/${encodeURIComponent(id)}/payment`, WIRE_SCHEMAS.CreatedPayment, {
    return_url: returnUrl
  });

  return mapResult(result, toCreatedPayment);
}

/**
 * Ask what happened to the payment.
 *
 * `not-found` is a legitimate answer, not an error to show: it is the state of an applicant who left
 * the card page without paying, which the abandoned-payment handling depends on distinguishing.
 */
export async function getPaymentStatus(id: string, config: ApiConfig): Promise<ApiResult<PaymentStatus>> {
  const result = await request(config, "GET", `/applications/${encodeURIComponent(id)}/payment`, WIRE_SCHEMAS.PaymentStatus);

  return mapResult(result, toPaymentStatus);
}

/**
 * Forward one supporting document.
 *
 * One call per file, matching the no-JavaScript add-another-file round trip. The bytes are never
 * stored here: this app has no store, and a 7MB buffer in a session is not one.
 */
export async function uploadDocument(id: string, file: DocumentUpload, config: ApiConfig): Promise<ApiResult<StoredDocument>> {
  const form = new FormData();
  form.append("file", new Blob([file.bytes as Uint8Array<ArrayBuffer>], { type: file.mimeType }), file.name);

  const result = await request(config, "POST", `/applications/${encodeURIComponent(id)}/documents`, WIRE_SCHEMAS.Document, form);

  return mapResult(result, toStoredDocument);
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
  accessToken?: string
): Promise<ApiResult<z.infer<S>>> {
  const url = `${withoutTrailingSlashes(config.baseUrl)}${path}`;
  const isForm = body instanceof FormData;
  const headers: Record<string, string> = { accept: "application/json" };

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
  const problem = WIRE_SCHEMAS.Problem.safeParse(payload);
  const message = problem.success ? problem.data.message : `deed-poll-api answered ${response.status}`;

  if (response.status === 400 || response.status === 422) {
    const validation = WIRE_SCHEMAS.ValidationProblem.safeParse(payload);
    if (validation.success) return { kind: "validation", status: response.status, message, fieldErrors: validation.data.errors };

    const refusal = WIRE_SCHEMAS.DraftRefusal.safeParse(payload);
    const fieldErrors = refusal.success ? Object.entries(refusal.data.fieldErrors ?? {}).map(([field, text]) => ({ field, message: text })) : [];
    return { kind: "validation", status: response.status, message, fieldErrors };
  }

  // On a citizen operation the api answers 401 for a missing, expired or foreign bearer and for a bad S2S
  // token alike, so it is read as the citizen's session being over: the one reading with a page to show.
  // A 403 is only ever about this service, and an operation with no bearer has no citizen to blame.
  if (response.status === 401 && hasCitizenBearer) return { kind: "unauthorized", status: 401, message };
  if (response.status === 401 || response.status === 403) return { kind: "auth", status: response.status, message };

  if (response.status === 404) return { kind: "not-found", status: response.status, message };
  if (response.status === 413) return { kind: "too-large", status: response.status, message };

  if (response.status === 409) {
    const conflict = WIRE_SCHEMAS.DraftConflict.safeParse(payload);
    return { kind: "conflict", status: response.status, message, ...(conflict.success ? { code: conflict.data.code } : {}) };
  }

  // 408 and 429 sit with the 5xxs: all of them are "come back shortly", not "your answers are wrong".
  if (response.status === 408 || response.status === 429 || response.status >= 500) {
    return { kind: "unavailable", status: response.status, message };
  }

  return { kind: "unknown", status: response.status, message };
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

function toApplication(wire: WireApplication): Application {
  return {
    id: wire.id,
    status: wire.status,
    answers: wire.answers,
    citizenship: wire.citizenship,
    reference: wire.reference,
    createdAt: wire.created_at
  };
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

function toDraftSummary(wire: WireDraftSummary): DraftSummary {
  return { id: wire.id, updatedAt: wire.updated_at, expiresAt: wire.expires_at };
}

function toSubmittedApplication(wire: WireSubmittedApplication): SubmittedApplication {
  return { id: wire.id, reference: wire.reference, status: wire.status, submittedAt: wire.submitted_at };
}

function toFee(wire: WireFee): Fee {
  return { code: wire.code, version: wire.version, amountPence: wire.amount_pence, description: wire.description };
}

function toCreatedPayment(wire: WireCreatedPayment): CreatedPayment {
  return { paymentReference: wire.payment_reference, nextUrl: wire.next_url, status: wire.status };
}

function toPaymentStatus(wire: WirePaymentStatus): PaymentStatus {
  return { paymentReference: wire.payment_reference, status: wire.status, amountPence: wire.amount_pence, paidAt: wire.paid_at };
}

function toStoredDocument(wire: WireDocument): StoredDocument {
  return { id: wire.id, name: wire.name, mimeType: wire.mime_type, size: wire.size };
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
 * - `not-found` — no such application, or no payment started yet
 * - `conflict` — already submitted, or not in a state that allows this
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
  /** On a `conflict` from a draft operation: which kind. Absent for a conflict on submit or payment. */
  code?: "STALE_REVISION" | "TOO_MANY_DRAFTS";
}

export type ApiErrorKind =
  | "validation"
  | "not-found"
  | "conflict"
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

export interface DraftSummary {
  id: string;
  updatedAt: string;
  expiresAt: string;
}

export interface Application {
  id: string;
  status: "draft" | "submitted" | "paid";
  answers: ApplicationAnswers;
  citizenship: Citizenship | null;
  reference: string | null;
  createdAt: string;
}

export interface SubmittedApplication {
  id: string;
  reference: string;
  status: "submitted";
  submittedAt: string;
}

export interface Fee {
  code: string;
  version: string;
  /** Pence. Formatted for display by the page, not here. */
  amountPence: number;
  description: string;
}

export interface CreatedPayment {
  paymentReference: string;
  nextUrl: string;
  status: PaymentStatusValue;
}

export interface PaymentStatus {
  paymentReference: string;
  status: PaymentStatusValue;
  amountPence: number;
  paidAt: string | null;
}

export type PaymentStatusValue = WirePaymentStatusValue;

export interface DocumentUpload {
  name: string;
  mimeType: string;
  bytes: Uint8Array;
}

export interface StoredDocument {
  id: string;
  name: string;
  mimeType: string;
  size: number;
}
