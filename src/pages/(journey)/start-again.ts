/**
 * `/start-again` — abandon whatever this browser holds and begin a new application.
 *
 * Exists because a filed application closes every journey page: `createJourneyPage` redirects each of
 * them to `/payment-return` once `isSubmitted` holds, so without this route a browser was locked to one
 * application until the 24-minute idle timeout expired — and the timeout is rolling, so someone who keeps
 * browsing never reaches it. A legal representative filing for a second client could not start, and a
 * shared or library machine was unusable for the next person. It is also what the 403 page's "Start again"
 * has always claimed to offer.
 *
 * A POST, not a link. It discards the session, and a GET that changes what the service holds can be fired
 * by an `<img src>` on any other site — which would discard a stranger's part-finished application. The
 * CSRF token makes it the applicant's own decision.
 *
 * Neither branch keeps the old session record. A visitor who is not signed in has it destroyed. A signed-in
 * citizen stays signed in, but on a new session id carrying only the sign-in: clearing the journey on the
 * same record let a slower request write the abandoned draft id and its payment hand-over marker back,
 * which reopened the slow-payer exception to the idle timeout (OWASP finding D2, plan
 * `docs/plans/20261213-start-again-stale-session.md`). A delayed write to the old id is refused by the store,
 * and the old cookie then reads as signed out.
 *
 * No template: it always redirects.
 */
import { deleteDraft } from "@hmcts/deed-poll-api-client";
import { clearJourney, getJourney, isSubmitted, JOURNEY_START_PATH } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { apiConfig } from "../../api/deed-poll-api.js";
import { signedInCitizen, startAfresh } from "../../auth/citizen-session.js";
import { HOLDS_PAYMENT_PATH, KEEP_OPEN_DRAFT } from "../../dashboard/dashboard-paths.js";
import { respondToDraftFailure } from "../../journey/draft-failure.js";

export const POST: RequestHandler = async (req, res) => {
  // A signed-in citizen starting another application stays signed in, on a new session id that carries only the sign-in
  // (`startAfresh`). Leaving a shared machine is what "Sign out" is for (plan `docs/plans/20261201-citizen-sign-in.md`).
  const citizen = signedInCitizen(req.session);
  if (citizen) {
    // The open draft goes first, so abandoning an application does not leave it saved for the retention period. A
    // filed application is the api's record and is not deleted. If the delete fails the journey is kept: clearing it
    // would orphan a draft that is resumed at the next sign-in, which is the opposite of starting again (plan decision 7).
    // From the dashboard the open draft is one of those listed, kept for the citizen to come back to (plan
    // `docs/plans/20261214-citizen-3b-dashboard.md`, decision 1), so only the journey is cleared.
    const { applicationId } = getJourney(req.session);
    const isKeepingDraft = req.body?.[KEEP_OPEN_DRAFT.name] === KEEP_OPEN_DRAFT.value;
    if (applicationId && !isKeepingDraft && !isSubmitted(getJourney(req.session))) {
      const deleted = await deleteDraft(applicationId, citizen.accessToken, apiConfig());
      if (!deleted.ok && deleted.error.kind !== "not-found") {
        console.error(`Could not delete the draft on starting again: ${deleted.error.kind}`);
        // A draft holding a payment is kept by the api, and so is its journey: the dashboard says why and lists it
        // (plan `docs/plans/20261214-citizen-3b-dashboard.md`, decision 3).
        if (deleted.error.kind === "conflict" && deleted.error.code === "HOLDS_PAYMENT") return res.redirect(303, HOLDS_PAYMENT_PATH);
        return respondToDraftFailure(deleted.error.kind === "unauthorized" ? "session-over" : "unavailable", req, res);
      }
    }
    await startAfresh(req);
    return res.redirect(303, JOURNEY_START_PATH);
  }

  // Cleared BEFORE the destroy, so a store that refuses the delete still leaves an unlocked session
  // rather than one that redirects every journey page to a finished application. The mutation is written
  // with the response in that case, because it marks the session modified.
  clearJourney(req.session);

  await new Promise<void>((resolve) => {
    req.session.destroy((error) => {
      // Logged, never fatal: the applicant asked to start again and an error page is not starting again.
      if (error) console.error("Could not destroy the session on starting again:", error);
      resolve();
    });
  });

  // 303 so the browser follows with a GET and a reload cannot re-post the abandonment.
  res.redirect(303, JOURNEY_START_PATH);
};
