/**
 * The behaviours the mock can be put into, as data.
 *
 * `deed-poll-api` is not deployed anywhere this app runs (docs/external-dependencies.md), so every test and
 * every local run of this app talks to the mock. What matters is that the AWKWARD paths are as easy to reach as
 * the happy one: a build that has only ever been driven through a working payment has never executed
 * its retry page.
 *
 * Scenarios are switched over HTTP (`POST /__mock/scenario`) rather than by restarting with a
 * different environment variable, so one Playwright run can walk the happy path and then the failure
 * path without a second server.
 */
import { type APPLICATION_STATUSES, DOCUMENT_ERROR_CODES, type WireCitizenNextStep, type WireDocumentErrorCode, type WirePaymentState } from "../api/wire.js";

const ALL_CITIZEN_OPERATIONS = [
  "list",
  "create",
  "read",
  "save",
  "delete",
  "start-payment",
  "read-payment",
  "submit",
  "upload",
  "list-documents",
  "delete-document"
] as const;

/**
 * `payment-success` is not a duplicate of `happy-path`: it stays `started` until the applicant is standing on
 * the "we are still checking your payment" page, which is the only way to exercise it. GOV.UK Pay really does
 * answer that way, and a build tested only against an immediately-successful payment renders that page for
 * the first time in production.
 *
 * Two `started`s, not one, because reaching that page costs two status reads: `/payment-return` reads the
 * payment to decide where to send the applicant, and `/payment-pending` reads it again rather than trusting
 * the redirect that brought them. With a single `started` the holding page can never render.
 *
 * `payment-pending` stays `started` until it is told otherwise. A payment that has not finished reads the
 * scenario on every check, so switching to `happy-path` is how a test tells it the money went through.
 *
 * The last state in a list repeats, so `["failed"]` stays failed however often it is read.
 */
export const MOCK_SCENARIOS = {
  "happy-path": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: null },
  "validation-rejection": { submit: "reject", paymentStates: ["success"], reachable: true, citizen: null },
  "payment-success": { submit: "accept", paymentStates: ["started", "started", "success"], reachable: true, citizen: null },
  "payment-failure": { submit: "accept", paymentStates: ["failed"], reachable: true, citizen: null },
  "payment-pending": { submit: "accept", paymentStates: ["started"], reachable: true, citizen: null },
  "api-unavailable": { submit: "accept", paymentStates: ["success"], reachable: false, citizen: null },
  "session-over": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "session-over" },
  "draft-gone": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "draft-gone" },
  "draft-stale": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "draft-stale" },
  "draft-limit": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "draft-limit" },
  "draft-refused": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "draft-refused" },
  "draft-too-large": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "draft-too-large" },
  "api-forbidden": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "api-forbidden" },
  "api-throttled": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "api-throttled" },
  "api-error": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "api-error" },
  "payments-unavailable": { submit: "accept", paymentStates: ["success"], reachable: true, citizen: "payments-unavailable" }
} as const satisfies Record<string, MockFixture>;

/**
 * What each citizen-operation scenario answers, and to which operations.
 *
 * Staged per operation because the api only says some things to some calls: `STALE_REVISION` is a save's
 * answer, `TOO_MANY_DRAFTS` a create's, and an expired draft is a 404 on every operation that names one.
 * Bodies are the api's own `{error, code}` and `{error, fieldErrors}` shapes (openapi.yaml).
 */
export const MOCK_CITIZEN_FAILURES = {
  "session-over": {
    status: 401,
    body: { error: "Unauthorized" },
    operations: ALL_CITIZEN_OPERATIONS
  },
  "draft-gone": {
    status: 404,
    body: { error: "Application not found" },
    operations: ["read", "save", "delete", "start-payment", "read-payment", "submit", "upload", "list-documents", "delete-document"]
  },
  "draft-stale": { status: 409, body: { error: "The application was changed", code: "STALE_REVISION" }, operations: ["save"] },
  "draft-limit": { status: 409, body: { error: "Too many saved applications", code: "TOO_MANY_DRAFTS" }, operations: ["create"] },
  "draft-refused": { status: 400, body: { error: "Invalid request", fieldErrors: { ajnewname_text_1: "refused" } }, operations: ["create", "save"] },
  "draft-too-large": { status: 413, body: { error: "The answers are too large" }, operations: ["create", "save"] },
  "api-forbidden": { status: 403, body: {}, operations: ALL_CITIZEN_OPERATIONS },
  "api-throttled": {
    status: 429,
    body: { error: "Too many requests" },
    headers: { "retry-after": "1" },
    operations: ALL_CITIZEN_OPERATIONS
  },
  "api-error": {
    status: 500,
    body: { error: "Internal error" },
    operations: ALL_CITIZEN_OPERATIONS
  },
  // GOV.UK Pay down while the api still serves drafts: the api answers a start 503, and nothing else fails.
  "payments-unavailable": { status: 503, body: { error: "Payments are unavailable" }, operations: ["start-payment"] }
} as const satisfies Record<string, CitizenFailure>;

export const DEFAULT_SCENARIO: MockScenario = "happy-path";

/**
 * The amount the mock's payments carry, so the response has the shape the api's does.
 *
 * Deliberately not the real fee: the fee belongs to the api, and nothing in this app reads it.
 */
export const MOCK_AMOUNT_PENCE = 4200;

/**
 * What `validation-rejection` answers a submit with: the api's `ApiError`, naming a journey field.
 *
 * Field-shaped rather than a bare message, because the point of the fixture is to prove the app can
 * put an API's complaint onto the right input's error summary.
 */
export const MOCK_VALIDATION_ERRORS = {
  error: "The application is incomplete",
  errors: [{ field: "ajnewname_text_1", message: "Enter the name you want to change to" }]
};

/**
 * Applications `POST /__mock/seed` can put in front of the next citizen, so a dashboard can be shown with drafts and
 * submitted applications in every status without walking the journey and paying each time.
 *
 * The drafts' answers are the journey's own field names, so continuing one lands on a real page: the named draft
 * stops after the new name, the untitled one after the journey type. `payment` is the draft's stored payment state;
 * `success` makes it paid, so the api would refuse to delete it (`HOLDS_PAYMENT`).
 *
 * `nextStep` is what the api's phase 4a would say about the step a submitted application waits for: `received` has a
 * usual figure, `being-considered` is taking longer than usual, and every other seed has none.
 */
export const MOCK_SEED_APPLICATIONS = {
  draft: {
    status: "IN_PROGRESS",
    answers: { journeytype_radios_1: "Adult", ajnewname_text_1: "Alex", ajnewname_text_2: "Sam", ajnewname_text_3: "Taylor" },
    progress: ["/journeytype", "/ajyourself", "/ajnewname"],
    payment: null,
    nextStep: null
  },
  "untitled-draft": { status: "IN_PROGRESS", answers: { journeytype_radios_1: "Minor" }, progress: ["/journeytype"], payment: null, nextStep: null },
  "paid-draft": {
    status: "IN_PROGRESS",
    answers: { journeytype_radios_1: "Adult", ajnewname_text_1: "Jordan", ajnewname_text_3: "Lee" },
    progress: ["/journeytype", "/ajyourself", "/ajnewname"],
    payment: "success",
    nextStep: null
  },
  "confirmation-needed": submittedSeed("CONFIRMATION_NEEDED", "Robin Ash"),
  "more-information-needed": submittedSeed("MORE_INFORMATION_NEEDED", "Casey Birch"),
  received: submittedSeed("RECEIVED", "Morgan Cedar", { usual_days: 14, longer_than_usual: false }),
  "being-considered": submittedSeed("BEING_CONSIDERED", "Riley Dale", { usual_days: 28, longer_than_usual: true }),
  "signature-needed": submittedSeed("SIGNATURE_NEEDED", "Jamie Elm"),
  "being-enrolled": submittedSeed("BEING_ENROLLED", "Quinn Fir"),
  enrolled: submittedSeed("ENROLLED", "Avery Glen"),
  returned: submittedSeed("RETURNED", "Drew Hazel")
} as const satisfies Record<string, MockSeedApplication>;

// `Object.hasOwn`, not `in`: `in` walks the prototype chain, so "toString" and "constructor" would pass
// as scenarios. The lookups that follow then yield `undefined`, whose falsy `reachable` makes the mock
// answer 503 to every contract endpoint for the rest of the process instead of rejecting the typo.
export function isMockScenario(value: unknown): value is MockScenario {
  return typeof value === "string" && Object.hasOwn(MOCK_SCENARIOS, value);
}

/**
 * What `POST /__mock/refuse-upload` makes the next upload answer, per code: the api's status for it. One-shot, so an
 * e2e spec can see one refusal and then attach the file that is accepted.
 */
export const MOCK_UPLOAD_REFUSALS: Readonly<Record<WireDocumentErrorCode, 400 | 409 | 503>> = {
  DOCUMENT_TYPE: 400,
  DOCUMENT_TOO_LARGE: 400,
  DOCUMENT_CONTENT: 400,
  DOCUMENT_EMPTY: 400,
  DOCUMENT_LIMIT_FIELD: 409,
  DOCUMENT_LIMIT_DRAFT: 409,
  DOCUMENT_LIMIT_CITIZEN: 409,
  DOCUMENT_CAPACITY: 409,
  OPERATION_REUSED: 409,
  DOCUMENT_UPLOAD_UNAVAILABLE: 503
};

export function isDocumentErrorCode(value: unknown): value is WireDocumentErrorCode {
  return typeof value === "string" && (DOCUMENT_ERROR_CODES as readonly string[]).includes(value);
}

export function isMockSeedApplication(value: unknown): value is MockSeedName {
  return typeof value === "string" && Object.hasOwn(MOCK_SEED_APPLICATIONS, value);
}

/** A submitted application in `status`, whose new name is `name` (given name, then surname). */
function submittedSeed(status: Exclude<ApplicationStatus, "IN_PROGRESS">, name: string, nextStep: WireCitizenNextStep | null = null): MockSeedApplication {
  const [given, surname] = name.split(" ");

  return {
    status,
    answers: { journeytype_radios_1: "Adult", ajnewname_text_1: given, ajnewname_text_3: surname },
    progress: [],
    payment: "success",
    nextStep
  };
}

export type CitizenOperation = (typeof ALL_CITIZEN_OPERATIONS)[number];

export interface CitizenFailure {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  operations: readonly CitizenOperation[];
}

interface MockFixture {
  /** A failure every matching citizen operation answers with, or null for the real behaviour. */
  citizen: keyof typeof MOCK_CITIZEN_FAILURES | null;
  /** Whether submit goes on to check the payment, or answers 400 naming a journey field. */
  submit: "accept" | "reject";
  /** States successive reads of an unfinished payment answer; the last one repeats. */
  paymentStates: readonly WirePaymentState[];
  /** When false every contract endpoint answers 503, leaving only the `__mock` control routes. */
  reachable: boolean;
}

export type MockScenario = keyof typeof MOCK_SCENARIOS;

export type MockSeedName = keyof typeof MOCK_SEED_APPLICATIONS;

export type ApplicationStatus = (typeof APPLICATION_STATUSES)[number];

export interface MockSeedApplication {
  /** `IN_PROGRESS` is a draft; any other is a submitted application's citizen status. */
  status: ApplicationStatus;
  answers: Readonly<Record<string, string>>;
  progress: readonly string[];
  payment: "success" | null;
  nextStep: WireCitizenNextStep | null;
}
