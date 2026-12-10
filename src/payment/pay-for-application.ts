/**
 * Asking `deed-poll-api` to start a card payment.
 *
 * `deed-poll-api` owns payment: it holds the fee and the GOV.UK Pay key, and GOV.UK Pay shows the amount.
 * This app knows one thing only, the URL to send the browser to, so **no fee code or amount appears
 * anywhere in this repo**, and neither do GOV.UK Pay keys.
 */
import { type ApiConfig, type ApiError, startPayment as startPaymentAtApi } from "@hmcts/deed-poll-api-client";
import { isSubmitted, type JourneyState } from "@hmcts/deed-poll-journey";
import { apiConfig } from "../api/deed-poll-api.js";
import { approvePaymentRedirect } from "./payment-origins.js";

/**
 * Start a card payment and get the URL to hand the browser to.
 *
 * The return URL is the api's own configuration. An answer with no `nextUrl` is a payment that has
 * already succeeded, so the answer is to go and ask what the payment's status actually is.
 *
 * The destination is checked against the approved origins before it is offered to the browser. The API
 * is trusted to *choose* where a card payment happens — it owns payment — but "trusted to choose"
 * and "trusted to send an applicant anywhere" are different grants, and only the first one is given.
 */
export async function startPayment(
  state: JourneyState,
  accessToken: string | undefined,
  config: ApiConfig = apiConfig(),
  logger: Pick<Console, "error"> = console
): Promise<StartPaymentOutcome> {
  if (!isSubmitted(state)) return { status: "not-submitted" };
  if (!accessToken) return { status: "failed", error: { kind: "unauthorized", message: "no signed-in citizen on this session" } };

  const result = await startPaymentAtApi(state.applicationId, accessToken, config);

  if (result.ok) {
    const { nextUrl } = result.data;
    if (nextUrl === null) return { status: "resolve-status" };

    const approval = approvePaymentRedirect(nextUrl);

    if (!approval.ok) {
      // The origin alone, never the URL: the path of a `nextUrl` carries the payment id, and the plan's
      // constraints put payment redirect URLs in the same class as tokens for logging purposes.
      logger.error(`Refusing a payment destination outside the approved origins: ${approval.origin ?? "not an absolute URL"}`);

      // `invalid-response` rather than a kind of its own. It is literally what happened — a 2xx whose
      // body this app will not act on — and it lands on the existing technical-failure copy, which
      // already offers a retry and confirms the application was sent.
      return { status: "failed", error: { kind: "invalid-response", message: "deed-poll-api returned a payment destination outside the approved origins" } };
    }

    return { status: "redirect", nextUrl };
  }

  return { status: "failed", error: result.error };
}

/** What to do with the applicant who pressed Continue on the fee page. */
export type StartPaymentOutcome =
  | { status: "not-submitted" }
  | { status: "redirect"; nextUrl: string }
  | { status: "resolve-status" }
  | { status: "failed"; error: ApiError };
