/**
 * Pick up a saved application at sign-in (plan `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, decision 5).
 *
 * A citizen with drafts goes to the next unanswered page of the most recently saved one. Choosing between several is
 * phase 3's dashboard. Nothing here may fail a sign-in: when the api cannot say, the citizen goes where they were going.
 */
import { type ApiConfig, getDraft, listDrafts } from "@hmcts/deed-poll-api-client";
import { getJourney, nextUnansweredPath, setApplicationId } from "@hmcts/deed-poll-journey";
import type { Request } from "express";
import { apiConfig } from "../api/deed-poll-api.js";

/** The page to land on, with the draft now open on the session, or undefined when there is no draft to resume. */
export async function resumeSavedApplication(req: Request, accessToken: string, config: ApiConfig = apiConfig()): Promise<string | undefined> {
  const listed = await listDrafts(accessToken, config);
  if (!listed.ok) {
    console.error(`Could not look for a saved application at sign-in: ${listed.error.kind}`);
    return undefined;
  }

  // The api lists newest first; sorting again keeps this right if that ever changes.
  const newest = [...listed.data].sort((a, b) => Date.parse(b.updatedAt) - Date.parse(a.updatedAt))[0];
  if (!newest) return undefined;

  const draft = await getDraft(newest.id, accessToken, config);
  if (!draft.ok) {
    console.error(`Could not read the saved application at sign-in: ${draft.error.kind}`);
    return undefined;
  }

  const state = getJourney(req.session);
  setApplicationId(state, draft.data.id);
  try {
    await new Promise<void>((resolve, reject) => req.session.save((error) => (error ? reject(error) : resolve())));
  } catch {
    // The draft is not open if the session could not say so, so the citizen goes where they were going.
    setApplicationId(state, undefined);
    console.error("Could not save the session while resuming a saved application");
    return undefined;
  }
  return nextUnansweredPath(draft.data.answers, draft.data.progress);
}
