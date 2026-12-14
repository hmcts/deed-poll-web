/**
 * What `/payment-return/{draftId}` does: read the payment, and submit when it is `success` (plan
 * `docs/plans/completed/20261210-govuk-pay-cutover.md`, decisions 5 to 7).
 *
 * **The id in the path is a lookup key only.** A session that holds a draft id keeps its own: a different one in the
 * path is sent to the session's own return path. A session holding none — it ended while the citizen was on the card
 * page, and they signed in again — reads the payment for the path's id under the citizen's own bearer. The api answers
 * 404 for anyone else's draft, so only a 200 puts the id on the session, and nothing but the id: the answers are read
 * from the draft by the pages that need them.
 *
 * Nothing about the outcome is carried in the URL, so there is nothing in it to tamper with.
 */
import { type ApiConfig, paymentStatus, submitApplication } from "@hmcts/deed-poll-api-client";
import { CHECK_ANSWERS_PATH, getJourney, isSubmitted, setApplicationId } from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";
import { apiConfig } from "../api/deed-poll-api.js";
import { signedInCitizen } from "../auth/citizen-session.js";
import { openDraftUploads } from "../journey/draft-session.js";
import { submitPaidApplication } from "../submission/submit-application.js";
import { pageForOutcome } from "./payment-destination.js";
import { APPLICATION_NOT_SENT_PATH, CONFIRMATION_PATH, PAYMENT_PROBLEM_PATH, PAYMENT_UNAVAILABLE_PATH, paymentReturnPath } from "./payment-paths.js";
import { outcomeForState, type PaymentOutcome, paymentOutcome } from "./payment-status.js";

/** Where a citizen with no draft the api will show them belongs: nothing is set, so the start. */
const START_PATH = "/";

export async function settlePaymentReturn(session: Session, draftId: string, config: ApiConfig = apiConfig()): Promise<ReturnOutcome> {
  const state = getJourney(session);

  if (state.applicationId && state.applicationId !== draftId) return { kind: "redirect", path: paymentReturnPath(state.applicationId) };
  if (isSubmitted(state)) return { kind: "redirect", path: CONFIRMATION_PATH };

  const accessToken = signedInCitizen(session)?.accessToken;
  if (!accessToken) return { kind: "signed-out" };

  const isRestoring = !state.applicationId;
  const outcome = isRestoring ? await restore(session, draftId, accessToken, config) : await paymentOutcome(state, accessToken, config);
  if (outcome === "replayed") return { kind: "submitted" };
  if (outcome === "signed-out") return { kind: "signed-out" };
  if (outcome === "unknown-draft") return { kind: "redirect", path: START_PATH };
  if (outcome === "unanswered") return { kind: "redirect", path: PAYMENT_UNAVAILABLE_PATH };

  // `no-application` on a session that holds the id may be an application already submitted — the payment routes
  // answer 404 once it is, and a lost submit response leaves the session without its reference. The submit replay
  // is the only citizen read of a reference, and it creates nothing.
  if (outcome === "paid" || outcome === "no-application") {
    // Every paid return reads the files from the api, whose list is the truth (plan
    // `docs/plans/20261214-citizen-5b-web-evidence-uploads.md`, decision 3), so the submit path's check sees what the api
    // holds now: not a restored session's nothing, nor a copy a file removed in another window has gone stale under.
    // Only on `paid`: a `no-application` draft may be filed, and there is nothing to list.
    if (outcome === "paid") {
      const listed = await openDraftUploads({ session }, config);
      if (!listed.ok) return listed.failure === "session-over" ? { kind: "signed-out" } : { kind: "redirect", path: PAYMENT_UNAVAILABLE_PATH };
    }
    return submit(session, draftId, outcome, config);
  }

  return { kind: "redirect", path: pageForOutcome(outcome, draftId) };
}

/**
 * Read the path's draft for a session that holds none. Only the api's 200 puts the id on the session.
 *
 * `unanswered` rather than `checking` for a failed read: the holding page works from the session's draft id, and
 * there is none to put there without the api's word that it is this citizen's.
 */
async function restore(
  session: Session,
  draftId: string,
  accessToken: string,
  config: ApiConfig
): Promise<PaymentOutcome | "unknown-draft" | "unanswered" | "replayed" | "signed-out"> {
  const result = await paymentStatus(draftId, accessToken, config);
  if (!result.ok) return result.error.kind === "not-found" ? replayed(session, draftId, accessToken, config) : "unanswered";

  setApplicationId(getJourney(session), draftId);
  return outcomeForState(result.data.state);
}

/**
 * A 404 from the payment read is also what a draft already submitted answers, and a submit whose response was lost
 * leaves a session that later lost its id with no other way to its reference. The submit replay is owner-scoped like
 * every citizen route and creates nothing for a submitted draft, so only its answer for this citizen's own submitted
 * draft puts the id and reference on the session. A refusal is a draft this citizen cannot see; an api that could not
 * answer, or a sign-in it refused, sets nothing but is not told it has no draft (hand review 2, finding 2).
 */
async function replayed(
  session: Session,
  draftId: string,
  accessToken: string,
  config: ApiConfig
): Promise<"replayed" | "unknown-draft" | "unanswered" | "signed-out"> {
  const replay = await submitApplication(draftId, accessToken, config);
  if (!replay.ok) {
    switch (replay.error.kind) {
      case "not-found":
      case "payment-required":
      case "conflict":
      case "validation":
        return "unknown-draft";
      case "unauthorized":
        return "signed-out";
      default:
        return "unanswered";
    }
  }

  const state = getJourney(session);
  setApplicationId(state, draftId);
  state.reference = replay.data.reference;
  return "replayed";
}

async function submit(session: Session, draftId: string, outcome: "paid" | "no-application", config: ApiConfig): Promise<ReturnOutcome> {
  const submitted = await submitPaidApplication(session, config);

  switch (submitted.status) {
    case "submitted":
      return { kind: "submitted" };
    case "signed-out":
      return { kind: "signed-out" };
    case "unavailable":
      return { kind: "redirect", path: PAYMENT_UNAVAILABLE_PATH };
    case "unstored-evidence":
      return { kind: "redirect", path: APPLICATION_NOT_SENT_PATH };
    case "problem":
      // On the replay the payment was never confirmed `success`, so a refusal is a draft gone or unpaid, not a paid
      // one the api refused: there is nothing to tell the citizen not to pay again for.
      return { kind: "redirect", path: outcome === "paid" ? PAYMENT_PROBLEM_PATH : CHECK_ANSWERS_PATH };
    case "payment":
      return { kind: "redirect", path: submitted.outcome === "no-application" ? CHECK_ANSWERS_PATH : pageForOutcome(submitted.outcome, draftId) };
  }
}

/**
 * - `redirect` — send the citizen to `path`
 * - `submitted` — the application was submitted; the session's id is regenerated and the citizen confirmed
 * - `signed-out` — the citizen's sign-in is over; they sign in again and come back here
 */
export type ReturnOutcome = { kind: "redirect"; path: string } | { kind: "submitted" } | { kind: "signed-out" };
