/**
 * The five behaviours the mock can be put into, as data.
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
  "happy-path": { submit: "accept", paymentStatuses: ["success"], reachable: true },
  "validation-rejection": { submit: "reject", paymentStatuses: ["success"], reachable: true },
  "payment-success": { submit: "accept", paymentStatuses: ["pending", "pending", "success"], reachable: true },
  "payment-failure": { submit: "accept", paymentStatuses: ["failed"], reachable: true },
  "api-unavailable": { submit: "accept", paymentStatuses: ["success"], reachable: false }
} as const satisfies Record<string, MockFixture>;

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

interface MockFixture {
  /** Whether `POST /applications/{id}/submit` allocates a reference or answers 422. */
  submit: "accept" | "reject";
  /** Statuses returned by successive `GET /applications/{id}/payment` calls; the last one repeats. */
  paymentStatuses: readonly WirePaymentStatusValue[];
  /** When false every contract endpoint answers 503, leaving only the `__mock` control routes. */
  reachable: boolean;
}

export type MockScenario = keyof typeof MOCK_SCENARIOS;
