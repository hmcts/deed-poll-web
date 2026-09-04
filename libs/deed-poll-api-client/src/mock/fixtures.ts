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
 * `payment-success` is not a duplicate of `happy-path`: it answers `pending` on the first status
 * check and `success` on the second, which is the only way to exercise the "we are checking your
 * payment" holding page. GOV.UK Pay really does answer that way, and a build tested only against an
 * immediately-successful payment renders that page for the first time in production.
 *
 * The last status in a list repeats, so `["failed"]` stays failed however often it is polled.
 */
export const MOCK_SCENARIOS = {
  "happy-path": { submit: "accept", paymentStatuses: ["success"], reachable: true },
  "validation-rejection": { submit: "reject", paymentStatuses: ["success"], reachable: true },
  "payment-success": { submit: "accept", paymentStatuses: ["pending", "success"], reachable: true },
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

export function isMockScenario(value: unknown): value is MockScenario {
  return typeof value === "string" && value in MOCK_SCENARIOS;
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
