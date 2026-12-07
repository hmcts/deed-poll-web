/**
 * The behaviours the mock can be put into, as data.
 *
 * `deed-poll-api` does not exist yet (docs/external-dependencies.md), so every test and every local
 * run of this app talks to the mock. What matters is that the AWKWARD paths are as easy to reach as
 * the happy one: a build that has only ever been driven through a working payment has never executed
 * its retry page.
 *
 * Scenarios are switched over HTTP (`POST /__mock/scenario`) rather than by restarting with a
 * different environment variable, so one Playwright run can walk the happy path and then the failure
 * path without a second server.
 */
import type { WireFee, WirePaymentStatusValue, WireValidationProblem } from "../api/wire.js";

/**
 * `payment-success` is not a duplicate of `happy-path`: it stays `pending` until the applicant is
 * standing on the "we are checking your payment" holding page, which is the only way to exercise it.
 * GOV.UK Pay really does answer that way, and a build tested only against an immediately-successful
 * payment renders that page for the first time in production.
 *
 * Two `pending`s, not one, because reaching that page costs two status polls: `/payment-return`
 * resolves the outcome to decide where to send the applicant, and `/payment-pending` resolves it
 * again rather than trusting the redirect that brought them — a page that states an outcome must ask
 * for it, or a Back or a bookmark says "we are checking" about a payment that has since resolved.
 * With a single `pending` the holding page can never render: the second poll answers `success` and
 * the applicant is redirected straight past it.
 *
 * The last status in a list repeats, so `["failed"]` stays failed however often it is polled.
 */
export const MOCK_SCENARIOS = {
  "happy-path": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: null },
  "validation-rejection": { submit: "reject", paymentStatuses: ["success"], reachable: true, citizen: null },
  "payment-success": { submit: "accept", paymentStatuses: ["pending", "pending", "success"], reachable: true, citizen: null },
  "payment-failure": { submit: "accept", paymentStatuses: ["failed"], reachable: true, citizen: null },
  "api-unavailable": { submit: "accept", paymentStatuses: ["success"], reachable: false, citizen: null },
  "session-over": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "session-over" },
  "draft-gone": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "draft-gone" },
  "draft-stale": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "draft-stale" },
  "draft-limit": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "draft-limit" },
  "draft-refused": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "draft-refused" },
  "draft-too-large": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "draft-too-large" },
  "api-forbidden": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "api-forbidden" },
  "api-throttled": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "api-throttled" },
  "api-error": { submit: "accept", paymentStatuses: ["success"], reachable: true, citizen: "api-error" }
} as const satisfies Record<string, MockFixture>;

/**
 * What each citizen-operation scenario answers, and to which operations.
 *
 * Staged per operation because the api only says some things to some calls: `STALE_REVISION` is a save's
 * answer, `TOO_MANY_DRAFTS` a create's, and an expired draft is a 404 on the three that name one.
 * Bodies are the api's own `{error, code}` and `{error, fieldErrors}` shapes (openapi.yaml).
 */
export const MOCK_CITIZEN_FAILURES = {
  "session-over": { status: 401, body: { error: "Unauthorized" }, operations: ["list", "create", "read", "save", "delete"] },
  "draft-gone": { status: 404, body: { error: "Application not found" }, operations: ["read", "save", "delete"] },
  "draft-stale": { status: 409, body: { error: "The application was changed", code: "STALE_REVISION" }, operations: ["save"] },
  "draft-limit": { status: 409, body: { error: "Too many saved applications", code: "TOO_MANY_DRAFTS" }, operations: ["create"] },
  "draft-refused": { status: 400, body: { error: "Invalid request", fieldErrors: { ajnewname_text_1: "refused" } }, operations: ["create", "save"] },
  "draft-too-large": { status: 413, body: { error: "The answers are too large" }, operations: ["create", "save"] },
  "api-forbidden": { status: 403, body: {}, operations: ["list", "create", "read", "save", "delete"] },
  "api-throttled": {
    status: 429,
    body: { error: "Too many requests" },
    headers: { "retry-after": "1" },
    operations: ["list", "create", "read", "save", "delete"]
  },
  "api-error": { status: 500, body: { error: "Internal error" }, operations: ["list", "create", "read", "save", "delete"] }
} as const satisfies Record<string, CitizenFailure>;

export const DEFAULT_SCENARIO: MockScenario = "happy-path";

/**
 * A fabricated fee.
 *
 * Deliberately not a real Fees Register code or amount: fee resolution belongs to the API, and a
 * plausible-looking value here is the sort of thing that gets copied into production config. The
 * real code, version and amount are item 9 in docs/external-dependencies.md.
 */
export const MOCK_FEE: WireFee = {
  code: "FEE-MOCK-0001",
  version: "1",
  amount_pence: 4200,
  description: "Mock fee — the real amount is resolved by deed-poll-api"
};

/**
 * What `validation-rejection` answers a submit with.
 *
 * Field-shaped rather than a bare message, because the point of the fixture is to prove the app can
 * put an API's complaint onto the right input's error summary.
 */
export const MOCK_VALIDATION_ERRORS: WireValidationProblem = {
  errors: [{ field: "ajnewname_text_1", message: "Enter the name you want to change to" }]
};

// `Object.hasOwn`, not `in`: `in` walks the prototype chain, so "toString" and "constructor" would pass
// as scenarios. The lookups that follow then yield `undefined`, whose falsy `reachable` makes the mock
// answer 503 to every contract endpoint for the rest of the process instead of rejecting the typo.
export function isMockScenario(value: unknown): value is MockScenario {
  return typeof value === "string" && Object.hasOwn(MOCK_SCENARIOS, value);
}

export type CitizenOperation = "list" | "create" | "read" | "save" | "delete";

export interface CitizenFailure {
  status: number;
  body: unknown;
  headers?: Record<string, string>;
  operations: readonly CitizenOperation[];
}

interface MockFixture {
  /** A failure every matching citizen operation answers with, or null for the real behaviour. */
  citizen: keyof typeof MOCK_CITIZEN_FAILURES | null;
  /** Whether `POST /applications/{id}/submit` allocates a reference or answers 422. */
  submit: "accept" | "reject";
  /** Statuses returned by successive `GET /applications/{id}/payment` calls; the last one repeats. */
  paymentStatuses: readonly WirePaymentStatusValue[];
  /** When false every contract endpoint answers 503, leaving only the `__mock` control routes. */
  reachable: boolean;
}

export type MockScenario = keyof typeof MOCK_SCENARIOS;
