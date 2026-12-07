/**
 * The citizen's answers live in a draft at `deed-poll-api`, not in the session (plan
 * `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, decisions 1 and 2).
 *
 * The journey engine still works on a `JourneyState` held on the session. So per request this module reads the open
 * draft INTO that state, the engine runs, and each valid page is saved back. What the draft carries — the answers, the
 * pages visited and the citizenship record — is then taken off the session again before it is written, so the session
 * keeps only the draft's id and the parts of the journey that are not the application's content.
 */
import { type ApiConfig, type ApiError, createDraft, type Draft, getDraft, saveDraft } from "@hmcts/deed-poll-api-client";
import { fieldNames, findJourney, getJourney, isSubmitted, type JourneyState, type PageDefinition } from "@hmcts/deed-poll-journey";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { apiConfig } from "../api/deed-poll-api.js";
import { signedInCitizen } from "../auth/citizen-session.js";
import { noteExpiry } from "./saved-until.js";

/** Why a draft could not be read or saved, in terms a page has copy for. */
export type DraftFailure = "session-over" | "gone" | "stale" | "too-many" | "too-large" | "unavailable";

export type DraftOutcome = { ok: true } | { ok: false; failure: DraftFailure };

/** The hidden field a journey form carries the draft revision in. */
const REVISION_FIELD = "_revision";

const OK: DraftOutcome = { ok: true };

/** The revision each request read, so its own save can quote it. Per request, so nothing about it is kept. */
const OPEN_REVISIONS = new WeakMap<Request, number>();

/**
 * Read the open draft into this request's journey state, if the citizen has one.
 *
 * A filed application is not read: from submission its journey is the application's, held as it always was.
 */
export async function openDraft(req: Request, config: ApiConfig = apiConfig()): Promise<DraftOutcome> {
  const state = getJourney(req.session);
  if (isSubmitted(state) || !state.applicationId) return OK;

  const accessToken = signedInCitizen(req.session)?.accessToken;
  if (!accessToken) return { ok: false, failure: "session-over" };

  const result = await getDraft(state.applicationId, accessToken, config);
  if (!result.ok) return failed(result.error, state);

  hydrate(state, result.data);
  OPEN_REVISIONS.set(req, result.data.revision);
  noteExpiry(req, result.data.expiresAt);
  return OK;
}

/**
 * Save the page just validated: its fields (`null` for one the citizen left blank), the pages visited and the
 * citizenship record. The first save creates the draft, so starting and leaving writes nothing.
 */
export async function saveDraftPage(req: Request, page: PageDefinition, config: ApiConfig = apiConfig()): Promise<DraftOutcome> {
  const state = getJourney(req.session);
  const accessToken = signedInCitizen(req.session)?.accessToken;
  if (!accessToken) return { ok: false, failure: "session-over" };

  // The revision the form was rendered against, when it posts one: a window left open while another saved then fails
  // as STALE_REVISION rather than overwriting. A post without it (a crafted one) is saved against what this request read.
  const revision = postedRevision(req) ?? OPEN_REVISIONS.get(req);
  if (state.applicationId && OPEN_REVISIONS.get(req) === undefined) return { ok: false, failure: "unavailable" };

  const result =
    state.applicationId && revision !== undefined
      ? await saveDraft(
          state.applicationId,
          {
            revision,
            answers: Object.fromEntries(fieldNames(page).map((name) => [name, state.answers[name] ?? null])),
            progress: state.visited,
            citizenship: state.citizenship ?? null
          },
          accessToken,
          config
        )
      : await createDraft({ answers: state.answers, progress: state.visited, citizenship: state.citizenship ?? null }, accessToken, config);
  if (!result.ok) return failed(result.error, state);

  state.applicationId = result.data.id;
  OPEN_REVISIONS.set(req, result.data.revision);
  noteExpiry(req, result.data.expiresAt);
  return OK;
}

/**
 * Whether the page being posted was rendered against an older draft than the one this request read. A post that
 * carries no revision is not stale: it is the crafted case `saveDraftPage` already treats as "against what was read".
 */
export function isPostedRevisionStale(req: Request): boolean {
  const posted = postedRevision(req);
  const current = OPEN_REVISIONS.get(req);
  return posted !== undefined && current !== undefined && posted !== current;
}

/** Put the open draft's revision where the page's form can carry it back. Nothing is set while there is no draft. */
export function showDraftRevision(req: Request, res: Response): void {
  const revision = OPEN_REVISIONS.get(req);
  if (revision !== undefined) res.locals.draftRevision = revision;
}

/**
 * Keep the draft's content off the session.
 *
 * Wraps `res.end`, which is where express-session decides whether to save: stripping on the way out leaves the session
 * as it was found, so a request that only read a draft writes nothing. A filed application's journey is left alone.
 */
export function draftContentNotKept(): RequestHandler {
  return (req: Request, res: Response, next: NextFunction) => {
    const end = res.end;
    res.end = ((...args: Parameters<Response["end"]>) => {
      // `findJourney`, not `getJourney`: creating a journey would make every probe and asset request save a session.
      const journey = req.session ? findJourney(req.session) : undefined;
      if (journey) removeContent(journey);
      return end.apply(res, args);
    }) as Response["end"];
    next();
  };
}

function postedRevision(req: Request): number | undefined {
  const posted: unknown = req.body?.[REVISION_FIELD];
  return typeof posted === "string" && /^\d{1,9}$/.test(posted) ? Number(posted) : undefined;
}

function hydrate(state: JourneyState, draft: Draft): void {
  state.answers = draft.answers;
  state.visited = draft.progress;
  if (draft.citizenship) state.citizenship = draft.citizenship;
  else delete state.citizenship;
}

function removeContent(state: JourneyState): void {
  if (isSubmitted(state)) return;
  state.answers = {};
  state.visited = [];
  delete state.citizenship;
}

function failed(error: ApiError, state: JourneyState): DraftOutcome {
  return { ok: false, failure: failureOf(error, state) };
}

function failureOf(error: ApiError, state: JourneyState): DraftFailure {
  switch (error.kind) {
    case "unauthorized":
      return "session-over";
    case "not-found":
      // Expired or deleted: the id names nothing, so it is forgotten and the citizen can start again.
      delete state.applicationId;
      return "gone";
    case "conflict":
      if (error.code === "STALE_REVISION") return "stale";
      return error.code === "TOO_MANY_DRAFTS" ? "too-many" : "unavailable";
    case "too-large":
      return "too-large";
    case "validation":
      // The page validated first, so this is a bug in this app. The status only: the body names the citizen's answers.
      console.error(`deed-poll-api refused a page save with status ${error.status}`);
      return "unavailable";
    default:
      return "unavailable";
  }
}
