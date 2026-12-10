/**
 * What happened to the payment, decided by the api and nothing else (plan `docs/plans/completed/20261210-govuk-pay-cutover.md`,
 * decision 5).
 *
 * ## "We do not know" is an answer of its own
 *
 * Card payments are asynchronous and the citizen's browser is not the channel the outcome arrives on: GOV.UK Pay
 * reports `started` or `submitted` while a payment is still being authorised. Collapsing an unknown outcome either
 * way is a defect in both directions:
 *
 *   - reported as PAID, the application is submitted for a payment that may yet fail;
 *   - reported as NOT PAID, the citizen is invited to pay a second time for a payment that succeeded.
 *
 * So every failure to get an answer — an unreachable api, a timeout, a response that does not match the contract —
 * resolves to `checking`, never to `not-paid`.
 *
 * ## A 404 and `not_started` are answers too
 *
 * `not_started` is a draft with no payment yet. A 404 is a draft the api will not show this citizen: another
 * citizen's, expired, unknown, or already submitted (the payment routes answer 404 once it is).
 *
 * ## Nothing is cached
 *
 * The status is asked for on every request and never written to the session.
 */
import { type ApiConfig, type PaymentState, paymentStatus } from "@hmcts/deed-poll-api-client";
import type { JourneyState } from "@hmcts/deed-poll-journey";
import { apiConfig } from "../api/deed-poll-api.js";

/**
 * How many times the holding page waits before it stops re-checking.
 *
 * A finite wait, because a payment can stay pending indefinitely. Without a cap the page refreshes forever, which
 * polls the api for the life of the session and leaves a screen reader announcing a page load every few seconds.
 */
export const MAX_PAYMENT_CHECKS = 10;

/** Ask the api what happened to the payment for this session's draft. */
export async function paymentOutcome(state: JourneyState, accessToken: string | undefined, config: ApiConfig = apiConfig()): Promise<PaymentOutcome> {
  if (!state.applicationId) return "no-application";

  // No bearer is no answer: the api cannot be asked, and that is never a terminal state.
  if (!accessToken) return "checking";

  const result = await paymentStatus(state.applicationId, accessToken, config);
  if (!result.ok) return result.error.kind === "not-found" ? "no-application" : "checking";

  return outcomeForState(result.data.state);
}

/** The outcome a payment state means. One exhaustive switch, so a state the api adds fails `tsc` until decided. */
export function outcomeForState(state: PaymentState): PaymentOutcome {
  switch (state) {
    case "success":
      return "paid";
    case "failed":
    case "cancelled":
    case "error":
      return "not-paid";
    case "created":
    case "started":
    case "submitted":
    case "capturable":
    case "unknown":
      // The payment exists and has not resolved.
      return "checking";
    case "not_started":
      return "no-payment";
    default:
      return unmappedPaymentState(state);
  }
}

/**
 * A payment state this app does not map. **Its job is to fail the build, not to run.**
 *
 * The parameter is `never`, so a member added to the wire enum makes `tsc` reject this call. At runtime the adapter
 * refuses a state outside the enum as `invalid-response` first; this body is a fail-safe for a pod older than the
 * api, and resolves the only safe way: never a terminal answer.
 */
function unmappedPaymentState(state: never): PaymentOutcome {
  // Not applicant data — an enum member the api chose. Safe to log, and the only signal a deployment is behind.
  console.error(`deed-poll-api answered a payment state this service does not map (${String(state)}); treating it as unresolved`);

  return "checking";
}

/** Count this wait, and say whether the holding page should keep re-checking after it. */
export function recordPaymentCheck(state: JourneyState): boolean {
  state.paymentChecks = (state.paymentChecks ?? 0) + 1;

  return state.paymentChecks < MAX_PAYMENT_CHECKS;
}

/** Forget the waiting, so a fresh payment attempt gets the full allowance of checks. */
export function resetPaymentChecks(state: JourneyState): void {
  delete state.paymentChecks;
}

/**
 * - `paid` — the api says the money is in. The only outcome that submits
 * - `not-paid` — declined, cancelled or errored. Another attempt can be made
 * - `checking` — nobody knows yet. Wait and ask again; never show either terminal state
 * - `no-payment` — the draft has no payment yet, so the citizen belongs on check your answers
 * - `no-application` — no draft on this session, or none the api will show this citizen
 */
export type PaymentOutcome = "paid" | "not-paid" | "checking" | "no-payment" | "no-application";
