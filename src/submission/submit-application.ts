/**
 * Submitting a paid draft and keeping its reference (plan `docs/plans/completed/20261210-govuk-pay-cutover.md`, decision 7).
 *
 * Called only by the return route, once the api has reported the payment `success`. The api checks the payment
 * itself and refuses an unpaid draft with 402, and answers a draft it has already submitted with the same reference
 * and nothing created — which is what makes a refreshed return page, or a lost response, safe.
 *
 * Everything here is a RESULT, never an exception — the adapter does not throw on a failed call.
 */
import { type ApiConfig, type ApiResult, type SubmittedApplication, submitApplication } from "@hmcts/deed-poll-api-client";
import { ensureJourneyId, getJourney, hasUnstoredUpload, PAGES, setApplicationId } from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";
import { apiConfig } from "../api/deed-poll-api.js";
import { signedInCitizen } from "../auth/citizen-session.js";
import { PAYMENT_RETURN_PATH } from "../payment/payment-paths.js";
import { type PaymentOutcome, paymentOutcome } from "../payment/payment-status.js";
import { recordSecurityEvent, type SecurityEvent } from "../security/security-event.js";
import { awaitSubmission, claimSubmission } from "./submit-once.js";

/** The one route that submits: this takes a session, not a request, so it names the route itself. */
const SUBMITTING_ROUTE = `${PAYMENT_RETURN_PATH}/:draftId`;

/** The journey's upload fields, which the api names in its refusal of a draft missing required evidence. */
const UPLOAD_FIELDS: ReadonlySet<string> = new Set(
  PAGES.flatMap((page) => page.fields)
    .filter((field) => field.type === "multiupload")
    .map((field) => field.name)
);

/**
 * Submit the session's draft, or say where the citizen belongs instead.
 *
 * The session is MUTATED on success: the reference is the record that this journey has been sent.
 */
export async function submitPaidApplication(session: Session, config: ApiConfig = apiConfig()): Promise<SubmitOutcome> {
  const state = getJourney(session);

  if (state.reference) return { status: "submitted", reference: state.reference };
  if (!state.applicationId) return { status: "payment", outcome: "no-application" };

  // A second check behind check-answers' (`docs/plans/completed/20261213-upload-evidence-gate.md`, decision 3): a payment started
  // before the gate, or a crafted return, must not file evidence nobody holds. Route-blind, because the answers that
  // decide the route are not loaded here; payment drops an abandoned branch's files so that cannot strand a paid draft.
  // No record of the files at all is one nobody read from the api: `payForJourney` records them before handing over to
  // payment, and the return route reads the api's list on every paid return, so this sees what the api holds now.
  if (state.uploads === undefined || hasUnstoredUpload(state)) return refused("unstored-evidence", { status: "unstored-evidence" });

  const accessToken = signedInCitizen(session)?.accessToken;
  if (!accessToken) return refused("signed-out", { status: "signed-out" });

  const journeyId = ensureJourneyId(state);
  const decision = claimSubmission(journeyId);
  if (!decision.proceed) {
    // A reload of the return page while the first is still submitting. The winner's reference is the answer; if it
    // failed, the holding page asks again rather than this request guessing.
    const record = await awaitSubmission(journeyId);
    if (!record) return { status: "payment", outcome: "checking" };

    // Write the winner's result into this request's own copy of the session — see `awaitSubmission`.
    setApplicationId(state, record.applicationId);
    state.reference = record.reference;
    return { status: "submitted", reference: record.reference };
  }

  const applicationId = state.applicationId;

  try {
    const submitted = await submitOnceMore(applicationId, accessToken, config);

    if (submitted.ok) {
      state.reference = submitted.data.reference;
      decision.claim.settle({ applicationId, reference: submitted.data.reference });
      recordSecurityEvent({ name: "submitted", reason: "api-accepted" }, SUBMITTING_ROUTE);
      return { status: "submitted", reference: submitted.data.reference };
    }

    switch (submitted.error.kind) {
      case "payment-required":
        // The body never says why, so ask the payment. A `paid` answer to that, after a 402, is the api
        // disagreeing with itself: wait and ask again rather than submit in a loop.
        return refused("payment-required", { status: "payment", outcome: await settledAfterRefusal(session, accessToken, config) });
      case "validation":
        // The api's own evidence rule (deed-poll-api plan 20261214-citizen-5a, decision 6): a required upload page with
        // no stored file. The citizen can put it right, so this is the not-sent page, not "do not pay again".
        if (submitted.error.fieldErrors?.some((error) => UPLOAD_FIELDS.has(error.field))) {
          return refused("unstored-evidence", { status: "unstored-evidence" });
        }
        return refused("api-refused", { status: "problem" });
      case "conflict":
      case "not-found":
        // `PAYMENT_ALREADY_USED`, a second `STALE_REVISION`, 400 or 404: none is reachable through the pages, and
        // the citizen has paid, so they are told not to pay again.
        return refused("api-refused", { status: "problem" });
      case "unavailable":
        return refused("api-unavailable", { status: "unavailable" });
      case "unauthorized":
        return refused("signed-out", { status: "signed-out" });
      default:
        // A timeout, or an answer this app could not read, may be a submit the api committed. The holding page
        // asks again, and the submit replay reads the reference back.
        return { status: "payment", outcome: "checking" };
    }
  } finally {
    // `fail()` after `settle()` is a no-op, so this releases the latch on every path that did not settle it.
    decision.claim.fail();
  }
}

function refused(reason: Extract<SecurityEvent, { name: "submission-refused" }>["reason"], outcome: SubmitOutcome): SubmitOutcome {
  recordSecurityEvent({ name: "submission-refused", reason }, SUBMITTING_ROUTE);
  return outcome;
}

/** A `STALE_REVISION` is a page save that landed between the read and the submit: submit once more. */
async function submitOnceMore(applicationId: string, accessToken: string, config: ApiConfig): Promise<ApiResult<SubmittedApplication>> {
  const first = await submitApplication(applicationId, accessToken, config);
  if (first.ok || first.error.kind !== "conflict" || first.error.code !== "STALE_REVISION") return first;

  return submitApplication(applicationId, accessToken, config);
}

async function settledAfterRefusal(session: Session, accessToken: string, config: ApiConfig): Promise<PaymentOutcome> {
  const outcome = await paymentOutcome(getJourney(session), accessToken, config);
  return outcome === "paid" ? "checking" : outcome;
}

/**
 * - `submitted` — the api allocated (or replayed) the reference
 * - `payment` — the payment is not in a state that submits; `outcome` says where the citizen belongs
 * - `problem` — a paid draft the api will not submit
 * - `unavailable` — the api cannot submit at the moment
 * - `signed-out` — the citizen's sign-in is over
 * - `unstored-evidence` — the journey holds an uploaded file the api has not stored, so nothing was sent
 */
export type SubmitOutcome =
  | { status: "submitted"; reference: string }
  | { status: "payment"; outcome: PaymentOutcome }
  | { status: "problem" }
  | { status: "unavailable" }
  | { status: "signed-out" }
  | { status: "unstored-evidence" };
