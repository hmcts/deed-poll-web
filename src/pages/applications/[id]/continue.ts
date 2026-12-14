/**
 * `POST /applications/{id}/continue` — carry on with a draft from "Your applications" (plan
 * `docs/plans/20261214-citizen-3b-dashboard.md`, decision 2).
 *
 * A POST with the CSRF token, not a link: it changes which draft the session has open. The draft is read first, so an
 * id the api does not give this citizen opens nothing. No payment logic here: starting a payment is idempotent at the
 * api, so the journey's own pay step picks up one that is unfinished or already taken.
 *
 * No template: it always redirects or hands over to `respondToDraftFailure`.
 */
import { getDraft } from "@hmcts/deed-poll-api-client";
import { clearJourney, findJourney, getJourney, nextUnansweredPath, setApplicationId } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { apiConfig } from "../../../api/deed-poll-api.js";
import { signedInCitizen } from "../../../auth/citizen-session.js";
import { APPLICATIONS_PATH, isApplicationId } from "../../../dashboard/dashboard-paths.js";
import { saveSession } from "../../../dashboard/save-session.js";
import { respondToDraftFailure } from "../../../journey/draft-failure.js";
import { openDraftUploads } from "../../../journey/draft-session.js";

export const POST: RequestHandler = async (req, res) => {
  const citizen = signedInCitizen(req.session);
  // `require-citizen` already guards this route; this keeps one mounted without it from asking the api as nobody.
  if (!citizen) return res.redirect(303, `/login?returnTo=${encodeURIComponent(APPLICATIONS_PATH)}`);

  const id = String(req.params.id);
  // An id that cannot be a draft's is the same answer as one the api does not give this citizen.
  if (!isApplicationId(id)) return res.redirect(303, APPLICATIONS_PATH);

  const draft = await getDraft(id, citizen.accessToken, apiConfig());
  if (!draft.ok) {
    console.error(`Could not open a draft from the dashboard: ${draft.error.kind}`);
    if (draft.error.kind === "not-found") return res.redirect(303, APPLICATIONS_PATH);
    return respondToDraftFailure(draft.error.kind === "unauthorized" ? "session-over" : "unavailable", req, res);
  }

  // Another draft's journey holds that draft's uploaded files and payment hand-over, which must not follow the citizen
  // into this one. The draft already open keeps its journey.
  if (findJourney(req.session)?.applicationId !== draft.data.id) clearJourney(req.session);
  setApplicationId(getJourney(req.session), draft.data.id);

  // The files the api holds for this draft, so its upload pages list them and the gate can see them (plan 5b decision 3).
  const uploads = await openDraftUploads(req);
  if (!uploads.ok) {
    console.error(`Could not list a draft's documents from the dashboard: ${uploads.failure}`);
    return respondToDraftFailure(uploads.failure, req, res);
  }

  if (!(await saveSession(req))) {
    console.error("Could not save the session while opening a draft from the dashboard");
    return respondToDraftFailure("unavailable", req, res);
  }
  res.redirect(303, nextUnansweredPath(draft.data.answers, draft.data.progress));
};
