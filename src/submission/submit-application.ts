/**
 * Sending the application: create the draft at `deed-poll-api`, submit it, keep the reference.
 *
 * Two calls rather than one because the contract separates them (`POST /applications` then
 * `POST /applications/{id}/submit`): a draft that exists but has not been submitted is the state an
 * abandoned or failed submission leaves behind, and it is one the API can report on. Collapsing them
 * would make a partial failure indistinguishable from never having tried.
 *
 * Everything here is a RESULT, never an exception — the adapter does not throw on a failed call, and a
 * rejected or unreachable API is an ordinary journey state that the page renders as copy.
 */
import { type ApiConfig, type ApiError, createDraft, getDraft, saveDraft, submitApplication as submitAtApi } from "@hmcts/deed-poll-api-client";
import { ensureJourneyId, getJourney, onRouteAnswers, type SubmissionBlocker, submissionBlocker } from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";
import { apiConfig } from "../api/deed-poll-api.js";
import { signedInCitizen } from "../auth/citizen-session.js";
import { applicationReference } from "./application-reference.js";
import { awaitSubmission, claimSubmission } from "./submit-once.js";

/**
 * Submit the journey held on this session, or say why it cannot be.
 *
 * The session is MUTATED on success: the application id and the reference are what every page after
 * this one works from, and they are the record that this journey has been sent. Express persists the
 * session with the response.
 */
export async function submitJourney(session: Session, config: ApiConfig = apiConfig()): Promise<SubmissionOutcome> {
  const state = getJourney(session);

  // Already sent: a refresh, or Submit pressed again on a page left open in another tab. Report the
  // reference that exists rather than allocating a second one for the same application.
  if (state.reference) return { status: "already-submitted", reference: state.reference };

  const blocker = submissionBlocker(state);
  if (blocker) return { status: "blocked", blocker };

  const journeyId = ensureJourneyId(state);
  const decision = claimSubmission(journeyId);
  if (!decision.proceed) {
    const record = await awaitSubmission(journeyId);
    if (!record) return { status: "failed", error: { kind: "unknown", message: "a concurrent submission of this application failed" } };

    // Write the winner's result into this request's own copy of the session — see `awaitSubmission`.
    state.applicationId = record.applicationId;
    state.reference = record.reference;
    return { status: "already-submitted", reference: record.reference };
  }

  // `onRouteAnswers`, not `state.answers`: the summary the applicant signed shows the route their
  // answers imply, and an abandoned branch's answers are kept in the session on purpose. Sending the
  // raw set filed personal data that appeared on no page they confirmed.
  const onRoute = onRouteAnswers(state);
  const draft = { answers: onRoute, citizenship: state.citizenship ?? null };

  try {
    // The draft the citizen's page saves created is reused: the api already holds every answer, and a second draft
    // would leave the first orphaned. Only a journey with no saved page has no id, and then submission is blocked
    // unless the answers are complete, so creating here is the fallback rather than the path.
    if (!state.applicationId) {
      const accessToken = signedInCitizen(session)?.accessToken;
      if (!accessToken) return { status: "failed", error: { kind: "unauthorized", message: "no signed-in citizen on this session" } };
      const created = await createDraft(draft, accessToken, config);
      if (!created.ok) return { status: "failed", error: created.error };
      state.applicationId = created.data.id;
    }
    const applicationId = state.applicationId;

    const trimmed = await dropOffRouteAnswers(applicationId, state, onRoute, session, config);
    // A conflict here is the citizen's own concurrent edit, not a filed application, so it must not read as "already submitted".
    if (!trimmed.ok)
      return { status: "failed", error: trimmed.error.kind === "conflict" ? { kind: "unknown", message: trimmed.error.message } : trimmed.error };

    const submitted = await submitAtApi(applicationId, config);
    if (!submitted.ok) {
      // A conflict on a draft THIS session created means the API committed a submission whose response
      // was lost — a timeout after the write. The application exists and holds a reference, so the
      // answer is to read it back: re-submitting would allocate a second reference for one application,
      // and reporting a failure would strand an applicant on the summary with a filed application they
      // can never pay for, because the payment leg gates on the reference.
      if (submitted.error.kind === "conflict") {
        const recovered = await applicationReference(state, config);
        if (recovered) {
          decision.claim.settle({ applicationId, reference: recovered });
          return { status: "already-submitted", reference: recovered };
        }
      }

      return { status: "failed", error: submitted.error };
    }

    state.reference = submitted.data.reference;
    decision.claim.settle({ applicationId, reference: submitted.data.reference });
    return { status: "submitted", reference: submitted.data.reference };
  } finally {
    // `fail()` after `settle()` is a no-op — the entry is already gone — so this releases the latch on
    // every path that did not settle it, including a thrown programming error.
    decision.claim.fail();
  }
}

/**
 * Page saves write answers to the draft and never remove any, so an abandoned branch's answers are still there when
 * the citizen submits. `submitAtApi` files the draft, so they are cleared first (`null` removes a field).
 */
async function dropOffRouteAnswers(
  applicationId: string,
  state: ReturnType<typeof getJourney>,
  onRoute: Record<string, unknown>,
  session: Session,
  config: ApiConfig
): Promise<{ ok: true } | { ok: false; error: ApiError }> {
  const stale = Object.keys(state.answers).filter((name) => !(name in onRoute));
  if (stale.length === 0) return { ok: true };

  const accessToken = signedInCitizen(session)?.accessToken;
  if (!accessToken) return { ok: false, error: { kind: "unauthorized", message: "no signed-in citizen on this session" } };

  const current = await getDraft(applicationId, accessToken, config);
  if (!current.ok) return current;

  const cleared = await saveDraft(
    applicationId,
    {
      revision: current.data.revision,
      answers: Object.fromEntries(stale.map((name) => [name, null])),
      progress: state.visited,
      citizenship: state.citizenship ?? null
    },
    accessToken,
    config
  );
  return cleared.ok ? { ok: true } : cleared;
}

/**
 * What happened, in terms the page can render.
 *
 * `already-submitted` is deliberately not an error: the applicant has an application and a reference,
 * and the right response is to carry on to payment.
 */
export type SubmissionOutcome =
  | { status: "submitted"; reference: string }
  | { status: "already-submitted"; reference: string }
  | { status: "blocked"; blocker: SubmissionBlocker }
  | { status: "failed"; error: ApiError };
