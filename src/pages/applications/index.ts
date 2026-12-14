/**
 * `/applications` — "Your applications", the signed-in citizen's dashboard (plan
 * `docs/plans/20261214-citizen-3b-dashboard.md`, decision 1).
 *
 * One card per application, in the api's order. Status, the action offered and whether a draft may be deleted are all
 * the api's (phase 3a): this page turns them into words and decides nothing about them. A status the api adds later
 * reaches here as `null` and its card shows no tag rather than failing the page.
 */
import { type ApplicationStatus, type ApplicationSummary, listApplications, type NextStep } from "@hmcts/deed-poll-api-client";
import { START_AGAIN_PATH } from "@hmcts/deed-poll-journey";
import type { RequestHandler, Response } from "express";
import { apiConfig } from "../../api/deed-poll-api.js";
import { signedInCitizen } from "../../auth/citizen-session.js";
import { APPLICATIONS_PATH, continuePath, deletePath, KEEP_OPEN_DRAFT } from "../../dashboard/dashboard-paths.js";
import { respondToDraftFailure } from "../../journey/draft-failure.js";
import { assertMirroredCopy, localeCopy } from "../../journey/page-copy.js";
import { longDate } from "../../journey/saved-until.js";

const ID = "applications/index";

/** Presentation only: a status that asks something of the citizen is orange, a finished one green, a returned one red. */
const TAG_CLASSES: Record<ApplicationStatus, string> = {
  IN_PROGRESS: "govuk-tag--blue",
  CONFIRMATION_NEEDED: "govuk-tag--orange",
  MORE_INFORMATION_NEEDED: "govuk-tag--orange",
  RECEIVED: "govuk-tag--light-blue",
  BEING_CONSIDERED: "govuk-tag--light-blue",
  SIGNATURE_NEEDED: "govuk-tag--orange",
  BEING_ENROLLED: "govuk-tag--light-blue",
  ENROLLED: "govuk-tag--green",
  RETURNED: "govuk-tag--red"
};

const en = {
  title: "Your applications",
  newApplication: "New application",
  statuses: {
    IN_PROGRESS: "In progress",
    CONFIRMATION_NEEDED: "We need you to confirm",
    MORE_INFORMATION_NEEDED: "We need more information",
    RECEIVED: "Received",
    BEING_CONSIDERED: "Being considered",
    SIGNATURE_NEEDED: "Sign and return your deed poll",
    BEING_ENROLLED: "Being enrolled",
    ENROLLED: "Enrolled",
    RETURNED: "Returned"
  } satisfies Record<ApplicationStatus, string>,
  rows: {
    reference: "Reference",
    submitted: "Submitted",
    started: "Started",
    savedUntil: "Saved until"
  },
  // How long the step the application waits on usually takes (plan `docs/plans/20261214-citizen-4b-next-step-timing.md`).
  // The figure and whether it is overdue are the api's; this page only words them.
  nextStep: {
    usualDay: "This step usually takes about 1 day.",
    usualDays: "This step usually takes about {days} days.",
    longerThanUsual: "This is taking longer than usual."
  },
  paid: "You've paid. Continue to send your application.",
  continue: "Continue",
  delete: "Delete",
  noApplications: "You have no applications.",
  startNew: "Start a new application",
  byPost: "Applications you made by post are not shown here. To ask about one, contact the court.",
  sendMessage: "Send us a message",
  telephone: "Telephone",
  deleted: "Application deleted",
  success: "Success",
  errorSummaryTitle: "There is a problem",
  holdsPayment: "This application has a payment and cannot be deleted",
  tooManyDrafts: "You already have 3 applications in progress. Finish or delete one before you start another.",
  unavailable: {
    title: "Sorry, there is a problem with the service",
    body: "We could not show your applications. Try again later."
  }
};

// The English, pending translation (plan decision 6): listed in docs/external-dependencies.md. The contact labels
// reuse the reviewed Welsh `/payment-problem` already carries.
const cy: typeof en = {
  ...en,
  sendMessage: "Anfonwch neges atom",
  telephone: "Ffôn",
  // TODO(welsh): English placeholder until translated (plan 5b decision 10).
  tooManyDrafts: "You already have 3 applications in progress. Finish or delete one before you start another."
};

const COPY = { en, cy };

assertMirroredCopy(ID, COPY);

export const GET: RequestHandler = async (req, res) => {
  const citizen = signedInCitizen(req.session);
  // `require-citizen` already guards this page; this keeps a route mounted without it from asking the api as nobody.
  if (!citizen) return res.redirect(`/login?returnTo=${encodeURIComponent(APPLICATIONS_PATH)}`);

  const copy = localeCopy(COPY, res);
  const listed = await listApplications(citizen.accessToken, apiConfig(), { include: "submitted" });
  if (!listed.ok) {
    console.error(`Could not list the citizen's applications: ${listed.error.kind}`);
    if (listed.error.kind === "unauthorized") return respondToDraftFailure("session-over", req, res);
    return res.status(503).render("draft-notice", { title: copy.unavailable.title, body: copy.unavailable.body });
  }

  // Set by the delete's redirect (`dashboard-paths.ts`); a forged one only shows its own visitor the message.
  const isDeleted = req.query.deleted === "1";
  const isHoldingPayment = req.query.notDeleted === "holds-payment";
  const hasTooManyDrafts = req.query.notStarted === "too-many-drafts";
  const errors = [...(isHoldingPayment ? [{ text: copy.holdsPayment }] : []), ...(hasTooManyDrafts ? [{ text: copy.tooManyDrafts }] : [])];

  res.render(ID, {
    title: copy.title,
    deletedBanner: isDeleted ? { titleText: copy.success, text: copy.deleted } : undefined,
    errorSummaryTitle: copy.errorSummaryTitle,
    errors: errors.length > 0 ? errors : undefined,
    applications: listed.data.map((application) => card(application, copy, res)),
    noApplications: copy.noApplications,
    startNew: copy.startNew,
    startNewAction: START_AGAIN_PATH,
    keepOpenDraft: KEEP_OPEN_DRAFT,
    byPost: copy.byPost,
    sendMessage: copy.sendMessage,
    telephone: copy.telephone
  });
};

function card(application: ApplicationSummary, copy: typeof en, res: Response): ApplicationCard {
  const isSubmitted = application.submittedAt !== null;
  const rows = [
    row(copy.rows.reference, application.reference),
    row(copy.rows.submitted, application.submittedAt && longDate(application.submittedAt, res)),
    row(copy.rows.started, application.startedAt && longDate(application.startedAt, res)),
    row(copy.rows.savedUntil, application.expiresAt && longDate(application.expiresAt, res))
  ].filter((candidate): candidate is SummaryRow => candidate !== undefined);

  return {
    title: application.title ?? copy.newApplication,
    tag: application.status ? { text: copy.statuses[application.status], classes: TAG_CLASSES[application.status] } : undefined,
    nextStep: nextStepLine(application.nextStep, copy),
    rows,
    paid: !isSubmitted && application.isPaid ? copy.paid : undefined,
    continue: application.action === "CONTINUE" ? { text: copy.continue, action: continuePath(application.id) } : undefined,
    delete: application.isDeletable ? { text: copy.delete, href: deletePath(application.id) } : undefined
  };
}

function nextStepLine(nextStep: NextStep | null, copy: typeof en): string | undefined {
  if (!nextStep) return undefined;
  if (nextStep.isLongerThanUsual) return copy.nextStep.longerThanUsual;
  return nextStep.usualDays === 1 ? copy.nextStep.usualDay : copy.nextStep.usualDays.replace("{days}", String(nextStep.usualDays));
}

function row(key: string, value: string | null | undefined): SummaryRow | undefined {
  return value ? { key: { text: key }, value: { text: value } } : undefined;
}

interface SummaryRow {
  key: { text: string };
  value: { text: string };
}

interface ApplicationCard {
  title: string;
  tag: { text: string; classes: string } | undefined;
  nextStep: string | undefined;
  rows: SummaryRow[];
  paid: string | undefined;
  continue: { text: string; action: string } | undefined;
  delete: { text: string; href: string } | undefined;
}
