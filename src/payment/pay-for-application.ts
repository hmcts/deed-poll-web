/**
 * Starting the payment for the session's draft: what check your answers' Submit and the "Try again" button do
 * (plan `docs/plans/completed/20261210-govuk-pay-cutover.md`, decision 4).
 *
 * `deed-poll-api` owns payment: it holds the fee, the GOV.UK Pay key and the return URL, and GOV.UK Pay shows the
 * amount. This app knows one thing only, the URL to send the browser to, so **no fee code or amount appears anywhere
 * in this repo**. Nothing is submitted here: the return route submits once the api reports the payment `success`.
 *
 * Everything here is a RESULT, never an exception — the adapter does not throw on a failed call.
 */
import { type ApiConfig, type ApiError, createDraft, deleteDocument, getDraft, saveDraft, startPayment } from "@hmcts/deed-poll-api-client";
import {
  getJourney,
  isSubmitted,
  type JourneyState,
  onRouteAnswers,
  onRouteUploads,
  type SubmissionBlocker,
  setApplicationId,
  submissionBlocker
} from "@hmcts/deed-poll-journey";
import type { Session } from "express-session";
import { apiConfig } from "../api/deed-poll-api.js";
import { signedInCitizen } from "../auth/citizen-session.js";
import { approvePaymentRedirect } from "./payment-origins.js";

/**
 * Check the answers are complete, create the draft if there is none, and start (or resume) its payment.
 *
 * The session is MUTATED when a draft is created here, since its id is what the return route works from, and when the
 * citizen is sent to the card page, whose time bounds the slow-payer return (`src/auth/session-lifetime.ts`).
 *
 * The destination is checked against the approved origins before it is offered to the browser. The api is trusted
 * to *choose* where a card payment happens, but "trusted to choose" and "trusted to send a citizen anywhere" are
 * different grants, and only the first one is given.
 */
export async function payForJourney(session: Session, config: ApiConfig = apiConfig(), logger: Pick<Console, "error"> = console): Promise<PayOutcome> {
  const state = getJourney(session);

  // Already sent: a page left open in another tab. There is nothing left to pay for.
  if (isSubmitted(state)) return { status: "submitted" };

  const blocker = submissionBlocker(state);
  if (blocker) return { status: "blocked", blocker };

  const accessToken = signedInCitizen(session)?.accessToken;
  if (!accessToken) return { status: "failed", error: { kind: "unauthorized", message: "no signed-in citizen on this session" } };

  // `onRouteAnswers`, not `state.answers`: the summary the citizen confirmed shows the route their answers imply,
  // and an abandoned branch's answers are kept in the session on purpose.
  const onRoute = onRouteAnswers(state);

  // The draft the citizen's page saves created is reused. Only a journey with no saved page has no id, so creating
  // here is the fallback rather than the path.
  let applicationId = state.applicationId;
  if (!applicationId) {
    const created = await createDraft({ answers: onRoute, citizenship: state.citizenship ?? null }, accessToken, config);
    if (!created.ok) return failure(created.error);
    applicationId = created.data.id;
    setApplicationId(state, applicationId);
  }

  const trimmed = await dropOffRouteAnswers(applicationId, state, onRoute, accessToken, config);
  // A conflict here is the citizen's own concurrent edit, not a payment, so it must not read as anything else.
  if (!trimmed.ok) return failure(trimmed.error.kind === "conflict" ? { kind: "unknown", message: trimmed.error.message } : trimmed.error);

  const dropped = await dropOffRouteFiles(applicationId, state, accessToken, config);
  if (!dropped.ok) return failure(dropped.error);

  const result = await startPayment(applicationId, accessToken, config);
  if (!result.ok) return failure(result.error);

  const { nextUrl } = result.data;
  // No `nextUrl` is a payment that has already succeeded: the return route reads it again and submits.
  if (nextUrl === null) return { status: "already-paid", applicationId };

  const approval = approvePaymentRedirect(nextUrl);
  if (!approval.ok) {
    // The origin alone, never the URL: the path of a `nextUrl` carries the payment id.
    logger.error(`Refusing a payment destination outside the approved origins: ${approval.origin ?? "not an absolute URL"}`);
    return { status: "failed", error: { kind: "invalid-response", message: "deed-poll-api returned a payment destination outside the approved origins" } };
  }

  state.paymentHandedOver = { applicationId, at: Math.floor(Date.now() / 1000) };
  return { status: "redirect", nextUrl };
}

/**
 * Page saves write answers to the draft and never remove any, so an abandoned branch's answers are still there.
 * The draft is what gets paid for and then submitted, so they are cleared first (`null` removes a field).
 */
async function dropOffRouteAnswers(
  applicationId: string,
  state: JourneyState,
  onRoute: Record<string, unknown>,
  accessToken: string,
  config: ApiConfig
): Promise<{ ok: true } | { ok: false; error: ApiError }> {
  const stale = Object.keys(state.answers).filter((name) => !(name in onRoute));
  if (stale.length === 0) return { ok: true };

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
 * An abandoned branch's files are on the draft at the api as well as here, and the draft is what gets filed, so they are
 * deleted there before the payment starts, as its answers are cleared. A 404 is a file already gone. Only then are they
 * forgotten here: the submit path refuses any unstored file it holds, route or not.
 */
async function dropOffRouteFiles(
  applicationId: string,
  state: JourneyState,
  accessToken: string,
  config: ApiConfig
): Promise<{ ok: true } | { ok: false; error: ApiError }> {
  const onRoute = onRouteUploads(state);
  const offRoute = Object.entries(state.uploads ?? {})
    .filter(([field]) => !(field in onRoute))
    .flatMap(([, files]) => files);

  for (const file of offRoute) {
    if (!file.documentId) continue;
    const deleted = await deleteDocument(applicationId, file.documentId, accessToken, config);
    if (!deleted.ok && deleted.error.kind !== "not-found") return deleted;
  }

  state.uploads = onRoute;
  return { ok: true };
}

function failure(error: ApiError): PayOutcome {
  if (error.kind === "not-found") return { status: "not-found" };
  // 503, and an api that cannot be reached: the payments-unavailable page.
  if (error.kind === "unavailable") return { status: "unavailable" };
  return { status: "failed", error };
}

/**
 * - `redirect` — send the browser to the card page
 * - `already-paid` — the draft's payment succeeded; its return route submits
 * - `submitted` — the session's application was already sent
 * - `blocked` — the answers are incomplete
 * - `not-found` — the api has no such draft for this citizen; back to check your answers
 * - `unavailable` — the api cannot take a payment at the moment
 * - `failed` — anything else, rendered as copy on the page that was pressed
 */
export type PayOutcome =
  | { status: "redirect"; nextUrl: string }
  | { status: "already-paid"; applicationId: string }
  | { status: "submitted" }
  | { status: "blocked"; blocker: SubmissionBlocker }
  | { status: "not-found" }
  | { status: "unavailable" }
  | { status: "failed"; error: ApiError };
