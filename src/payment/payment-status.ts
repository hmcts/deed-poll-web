/**
 * What happened to the payment, decided by the API and nothing else.
 *
 * ## Only three answers, and "we do not know" is one of them
 *
 * Card payments are asynchronous and the applicant's browser is not the channel the outcome arrives
 * on: GOV.UK Pay answers `pending` while a payment is still being authorised, and `deed-poll-api` is
 * the registered `call_back_url`, so the API can learn of a success minutes after the applicant has
 * closed the tab. An unknown outcome therefore has to be a state of its own. Collapsing it either way
 * is a real defect in both directions:
 *
 *   - reported as PAID, the applicant is shown a confirmation for a payment that may yet fail;
 *   - reported as NOT PAID, the applicant is invited to pay a second time for a payment that succeeded.
 *
 * So every failure to get an answer — an unreachable API, a timeout, a response that does not match the
 * contract — resolves to `checking`, never to `not-paid`.
 *
 * ## Except a 404, which is an answer
 *
 * `not-found` means no payment has ever been started for this application. That is not an error: it is
 * exactly what an applicant who left the card page without paying looks like when they come back, or
 * who never came back at all and returned to the service later. It is the only kind of failure that
 * genuinely means "unpaid", which is what makes the abandoned-payment case handleable rather than a
 * dead end.
 *
 * ## Nothing is cached
 *
 * The status is asked for on every request and never written to the session. The session records that
 * an application was submitted and how long the holding page has been waiting; whether it is paid is
 * the API's to state.
 */
import { type ApiConfig, paymentStatus } from "@hmcts/deed-poll-api-client";
import { isSubmitted, type JourneyState } from "@hmcts/deed-poll-journey";
import { apiConfig } from "../api/deed-poll-api.js";

/**
 * How many times the holding page waits before it stops re-checking.
 *
 * A finite wait, because a payment can stay pending indefinitely — a provider outage, or an applicant
 * who closed the card page mid-authorisation. Without a cap the page refreshes forever, which polls the
 * API for the life of the session and leaves a screen reader announcing a page load every few seconds.
 */
export const MAX_PAYMENT_CHECKS = 10;

/** Ask the API what happened to this application's payment. */
export async function paymentOutcome(state: JourneyState, accessToken: string | undefined, config: ApiConfig = apiConfig()): Promise<PaymentOutcome> {
  // `isSubmitted`, not merely a draft id: a submit the API refused leaves its draft behind, and the API
  // answers 404 for a payment on it — which reads as `not-paid` and routes to a page stating the
  // application has been sent.
  if (!isSubmitted(state)) return "no-application";

  // No bearer is no answer: the api cannot be asked, and that is never a terminal state.
  if (!accessToken) return "checking";

  const result = await paymentStatus(state.applicationId, accessToken, config);
  if (!result.ok) return result.error.kind === "not-found" ? "not-paid" : "checking";

  switch (result.data.state) {
    case "success":
      return "paid";
    case "failed":
    case "cancelled":
    case "error":
    case "not_started":
      return "not-paid";
    case "created":
    case "started":
    case "submitted":
    case "capturable":
    case "unknown":
      // The payment exists and has not resolved.
      return "checking";
    default:
      return unmappedPaymentStatus(result.data.state);
  }
}

/**
 * A payment status this app does not map. **Its job is to fail the build, not to run.**
 *
 * Task 2 of `docs/plans/fees-and-pay-2-web-cutover.md` requires the mapping above to be exhaustive, so
 * that a state the backend adds must be decided deliberately rather than falling into whichever branch
 * happened to be the `default`. Declaring the parameter `never` is what enforces it: add a member to
 * `paymentStatusValueSchema` and `tsc` rejects this call, naming the unhandled state. The previous
 * `default: return "checking"` compiled clean and silently absorbed it — which is the dangerous direction
 * for `created`/`pending` but the *wrong* one for anything terminal, because a new terminal state would
 * have held an applicant on a holding page until the check allowance ran out instead of telling them
 * anything.
 *
 * **Unreachable at runtime**, and deliberately not a `throw`. `paymentStatusValueSchema` is a `z.enum`, so
 * a status outside the list is rejected by the adapter as `invalid-response` long before it reaches this
 * switch — which already resolves to `checking` on line 53. This exists for the compiler; the runtime body
 * is a fail-safe for the case where a deployed pod is older than the API it is talking to, and it resolves
 * the only safe way: never a terminal answer.
 */
function unmappedPaymentStatus(status: never): PaymentOutcome {
  // Not applicant data — an enum member the backend chose. Safe to log, and the only signal that a
  // deployment is behind the API.
  console.error(`deed-poll-api answered a payment status this service does not map (${String(status)}); treating it as unresolved`);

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
 * - `paid` — the API says the money is in. The only route to a confirmation page
 * - `not-paid` — declined, cancelled, errored, or never started. Another attempt can be made
 * - `checking` — nobody knows yet. Wait and ask again; never show either terminal state
 * - `no-application` — nothing has been submitted from this session, so there is nothing to pay for
 */
export type PaymentOutcome = "paid" | "not-paid" | "checking" | "no-application";
