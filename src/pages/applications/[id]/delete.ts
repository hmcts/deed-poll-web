/**
 * `/applications/{id}/delete` — confirm, then delete, a draft (plan `docs/plans/20261214-citizen-3b-dashboard.md`,
 * decision 3).
 *
 * Whether a draft may be deleted is the api's: the confirmation is offered only for one it lists as deletable, and the
 * delete itself may still be refused `HOLDS_PAYMENT`, which this turns into the dashboard's error summary.
 */
import { deleteDraft, listApplications } from "@hmcts/deed-poll-api-client";
import { clearJourney, findJourney } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { apiConfig } from "../../../api/deed-poll-api.js";
import { signedInCitizen } from "../../../auth/citizen-session.js";
import { APPLICATIONS_PATH, DELETED_PATH, deletePath, HOLDS_PAYMENT_PATH, isApplicationId } from "../../../dashboard/dashboard-paths.js";
import { saveSession } from "../../../dashboard/save-session.js";
import { respondToDraftFailure } from "../../../journey/draft-failure.js";
import { assertMirroredCopy, localeCopy } from "../../../journey/page-copy.js";

const ID = "applications/[id]/delete";

const SIGN_IN_PATH = `/login?returnTo=${encodeURIComponent(APPLICATIONS_PATH)}`;

const en = {
  title: "Are you sure you want to delete this application?",
  newApplication: "New application",
  confirm: "Yes, delete it",
  cancel: "Cancel"
};

// The English, pending translation (plan decision 6): listed in docs/external-dependencies.md.
const cy: typeof en = { ...en };

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = async (req, res) => {
  const citizen = signedInCitizen(req.session);
  if (!citizen) return res.redirect(SIGN_IN_PATH);

  const id = String(req.params.id);
  if (!isApplicationId(id)) return res.redirect(APPLICATIONS_PATH);

  // The list rather than the draft, because the list carries the card's title and whether the api allows the delete.
  const listed = await listApplications(citizen.accessToken, apiConfig());
  if (!listed.ok) {
    console.error(`Could not read the application to delete: ${listed.error.kind}`);
    return respondToDraftFailure(listed.error.kind === "unauthorized" ? "session-over" : "unavailable", req, res);
  }

  const application = listed.data.find((candidate) => candidate.id === id && candidate.isDeletable);
  if (!application) return res.redirect(APPLICATIONS_PATH);

  const copy = localeCopy(COPY, res);
  res.render(ID, {
    title: copy.title,
    applicationTitle: application.title ?? copy.newApplication,
    confirm: copy.confirm,
    cancel: copy.cancel,
    action: deletePath(id),
    cancelHref: APPLICATIONS_PATH
  });
};

export const POST: RequestHandler = async (req, res) => {
  const citizen = signedInCitizen(req.session);
  if (!citizen) return res.redirect(303, SIGN_IN_PATH);

  const id = String(req.params.id);
  // Nothing by that id can exist, so there is nothing to delete: the api's 404 answer, without asking it.
  if (!isApplicationId(id)) return res.redirect(303, APPLICATIONS_PATH);

  const deleted = await deleteDraft(id, citizen.accessToken, apiConfig());
  if (!deleted.ok && deleted.error.kind !== "not-found") {
    console.error(`Could not delete a draft from the dashboard: ${deleted.error.kind}`);
    if (deleted.error.kind === "conflict" && deleted.error.code === "HOLDS_PAYMENT") return res.redirect(303, HOLDS_PAYMENT_PATH);
    return respondToDraftFailure(deleted.error.kind === "unauthorized" ? "session-over" : "unavailable", req, res);
  }

  // A journey left pointing at a deleted draft would answer its next page with "no longer available".
  if (findJourney(req.session)?.applicationId === id) {
    clearJourney(req.session);
    if (!(await saveSession(req))) console.error("Could not save the session after deleting the open draft");
  }
  res.redirect(303, DELETED_PATH);
};
