/**
 * Asking `deed-poll-api` what the fee is, and asking it to start a card payment.
 *
 * `deed-poll-api` owns Fees & Pay (plan decision 4): it creates the service request, holds the payment
 * state and is the registered `call_back_url`. This app knows two things only — the amount to display
 * and the URL to send the browser to — so **no fee code, fee version or amount appears anywhere in
 * this repo**, and neither do S2S credentials or GOV.UK Pay keys.
 *
 * Both functions take the journey STATE rather than an application id, so the "this application has
 * not been submitted" case is answered here instead of being re-derived by each page: a fee has no
 * meaning until there is a submitted application to charge for.
 *
 * "Submitted" is `isSubmitted`, i.e. a REFERENCE — not merely a draft id. Gating on the draft id charged
 * for applications that do not exist: a submit the API refused leaves its draft on the session so a
 * retry can reuse it, and the fee page then quoted an amount, offered Continue, and the retry page told
 * the applicant their application had been sent.
 */
import { type ApiConfig, type ApiError, createPayment, getFee } from "@hmcts/deed-poll-api-client";
import { isSubmitted, type JourneyState } from "@hmcts/deed-poll-journey";
import { apiConfig } from "../api/deed-poll-api.js";

/** The amount to display, resolved by the API. */
export async function feeToPay(state: JourneyState, config: ApiConfig = apiConfig()): Promise<FeeOutcome> {
  if (!isSubmitted(state)) return { status: "not-submitted" };

  const result = await getFee(state.applicationId, config);
  if (!result.ok) return { status: "failed", error: result.error };

  // The fee's code, version and description are deliberately dropped: the code and version are the
  // API's business with the Fees Register, and the description is English-only text from an API, which
  // must never reach a page that has to read in Welsh.
  return { status: "resolved", amountPence: result.data.amountPence };
}

/**
 * Start a card payment and get the URL to hand the browser to.
 *
 * `returnUrl` is where the card page sends the applicant back, and it carries no reference, amount or
 * status — see `./return-url.ts`. A `conflict` is not a failure to report: it means the API will not
 * start a payment in this application's current state, which almost always means one has already
 * succeeded, so the answer is to go and ask what the payment's status actually is.
 */
export async function startPayment(state: JourneyState, returnUrl: string, config: ApiConfig = apiConfig()): Promise<StartPaymentOutcome> {
  if (!isSubmitted(state)) return { status: "not-submitted" };

  const result = await createPayment(state.applicationId, returnUrl, config);
  if (result.ok) return { status: "redirect", nextUrl: result.data.nextUrl };
  if (result.error.kind === "conflict") return { status: "resolve-status" };

  return { status: "failed", error: result.error };
}

/** What there is to show on the fee page. */
export type FeeOutcome = { status: "not-submitted" } | { status: "resolved"; amountPence: number } | { status: "failed"; error: ApiError };

/** What to do with the applicant who pressed Continue on the fee page. */
export type StartPaymentOutcome =
  | { status: "not-submitted" }
  | { status: "redirect"; nextUrl: string }
  | { status: "resolve-status" }
  | { status: "failed"; error: ApiError };
