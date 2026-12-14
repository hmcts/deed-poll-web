/**
 * `/apply-as-an-adult` — where `/minorsmaritalstatus` = Yes sends a married minor (plan
 * `docs/plans/20261214-citizen-minor-journey.md`, decision 1).
 *
 * Not a captured page: the spec only hints "You will be directed to complete an adult application" and leaves what
 * happens open (`journey-map.md` §7, open question 2). So it says why, and offers one action, which POSTs to
 * `/start-again` WITHOUT the keep-draft field: the minor draft is deleted at the api, the citizen gets a fresh session
 * carrying only the sign-in, and lands on `/journeytype`. Nothing from the minor answers carries over.
 *
 * A one-off controller page rather than a journey page: it asks nothing, so it is not in the page registry, and a route
 * that reaches it is incomplete here and can never reach payment.
 */
import { START_AGAIN_PATH } from "@hmcts/deed-poll-journey";
import type { RequestHandler } from "express";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";

const ID = "apply-as-an-adult";

const BACK_LINK = "/minorsmaritalstatus";

const en = {
  title: "You need to make an adult application",
  reason:
    "Because the minor is, or has been, married or in a civil partnership, their name cannot be changed with a minor application. You need to make an adult application instead.",
  warning: "Starting an adult application deletes the answers you have given so far. You will need to answer the questions again.",
  action: "Start an adult application"
};

const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "You need to make an adult application",
  // TODO(welsh): English placeholder until translated.
  reason:
    "Because the minor is, or has been, married or in a civil partnership, their name cannot be changed with a minor application. You need to make an adult application instead.",
  // TODO(welsh): English placeholder until translated.
  warning: "Starting an adult application deletes the answers you have given so far. You will need to answer the questions again.",
  // TODO(welsh): English placeholder until translated.
  action: "Start an adult application"
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = (_req, res) => {
  const copy = localeCopy(COPY, res);

  res.render(ID, { ...copy, backLink: BACK_LINK, startAgainPath: START_AGAIN_PATH });
};
