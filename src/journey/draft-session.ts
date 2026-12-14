/**
 * The citizen's answers live in a draft at `deed-poll-api`, not in the session (plan
 * `docs/plans/completed/20261202-citizen-2c-save-and-return.md`, decisions 1 and 2).
 *
 * The journey engine still works on a `JourneyState` held on the session. So per request this module reads the open
 * draft INTO that state, the engine runs, and each valid page is saved back. What the draft carries — the answers, the
 * pages visited and the citizenship record — is then taken off the session again before it is written, so the session
 * keeps only the draft's id and the parts of the journey that are not the application's content.
 */
import { type ApiConfig, type ApiError, type CitizenDocument, createDraft, type Draft, getDraft, listDocuments, saveDraft } from "@hmcts/deed-poll-api-client";
import {
  fieldNames,
  findJourney,
  getJourney,
  type HeldFile,
  isSubmitted,
  type JourneyState,
  type PageDefinition,
  setApplicationId
} from "@hmcts/deed-poll-journey";
import type { NextFunction, Request, RequestHandler, Response } from "express";
import { apiConfig } from "../api/deed-poll-api.js";
import { signedInCitizen } from "../auth/citizen-session.js";
import { noteExpiry } from "./saved-until.js";

/** Why a draft could not be read or saved, in terms a page has copy for. */
export type DraftFailure = "session-over" | "gone" | "stale" | "too-many" | "too-large" | "unavailable";

export type DraftOutcome = { ok: true } | { ok: false; failure: DraftFailure };

/** The hidden field a journey form carries the draft revision in. */
const REVISION_FIELD = "_revision";

/**
 * The hidden field a journey form carries the draft id in. The session's open draft can change under a form left open
 * (Continue on "Your applications" in another tab), and revisions are per draft, so the revision alone cannot tell.
 */
const DRAFT_FIELD = "_draft";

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
 * Rebuild the open draft's held files from the api's list (plan `docs/plans/20261214-citizen-5b-web-evidence-uploads.md`,
 * decision 3). The api's list is the truth: what the session remembered is replaced, not merged, so a file removed in
 * another window is gone here too. A failed read is a failure, never an empty list, which would pass a required upload
 * page with no evidence. A filed application, or a journey with no draft yet, has nothing at the api to read.
 */
export async function openDraftUploads(req: Pick<Request, "session">, config: ApiConfig = apiConfig()): Promise<DraftOutcome> {
  const state = getJourney(req.session);
  if (isSubmitted(state) || !state.applicationId) return OK;

  const accessToken = signedInCitizen(req.session)?.accessToken;
  if (!accessToken) return { ok: false, failure: "session-over" };

  const result = await listDocuments(state.applicationId, accessToken, config);
  if (!result.ok) return failed(result.error, state);

  state.uploads = byField(result.data);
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
  if (isPostedForAnotherDraft(req)) return { ok: false, failure: "stale" };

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

  setApplicationId(state, result.data.id);
  OPEN_REVISIONS.set(req, result.data.revision);
  noteExpiry(req, result.data.expiresAt);
  return OK;
}

/**
 * Whether the page being posted was rendered against an older draft than the one this request read, or against another
 * draft altogether. A post that carries neither field is not stale: it is the crafted case `saveDraftPage` already
 * treats as "against what was read".
 */
export function isPostedRevisionStale(req: Request): boolean {
  const posted = postedRevision(req);
  const current = OPEN_REVISIONS.get(req);
  if (isPostedForAnotherDraft(req)) return true;
  return posted !== undefined && current !== undefined && posted !== current;
}

/**
 * Whether the form was rendered while another draft, or none, was open. An empty field is the form of a new application,
 * so it does not match a draft opened since in another tab. Every form that carries a revision now carries the draft
 * too, so a revision without one is a form rendered before the field existed: it cannot say which draft it belongs to,
 * and revisions are per draft, so it is treated as another's. A post with neither field is the crafted case: it can
 * only reach the citizen's own open draft, which the api scopes to them.
 */
export function isPostedForAnotherDraft(req: Request): boolean {
  const posted: unknown = req.body?.[DRAFT_FIELD];
  if (typeof posted !== "string") return postedRevision(req) !== undefined;
  return posted !== (getJourney(req.session).applicationId ?? "");
}

/**
 * Put the open draft's id, empty while there is none, and its revision where the page's form can carry them back.
 * Called on a failed read too, so a page re-shown with the citizen's input still names the draft it belongs to.
 */
export function showDraftRevision(req: Request, res: Response): void {
  res.locals.draftId = getJourney(req.session).applicationId ?? "";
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

function byField(documents: readonly CitizenDocument[]): Record<string, HeldFile[]> {
  const uploads: Record<string, HeldFile[]> = {};
  for (const document of documents) {
    // The api's id is both the held file's handle and its proof of storage, as it is when a file is attached.
    const held: HeldFile = { id: document.id, documentId: document.id, name: document.name, mimeType: document.mimeType, size: document.sizeBytes };
    uploads[document.field] = [...(uploads[document.field] ?? []), held];
  }
  return uploads;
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
      setApplicationId(state, undefined);
      return "gone";
    case "conflict":
      if (error.code === "STALE_REVISION") return "stale";
      return error.code === "TOO_MANY_DRAFTS" ? "too-many" : "unavailable";
    case "too-large":
      return "too-large";
    case "validation":
      // The page validated first, so this is a bug in this app. Logged, with the status only, by `logApiFailure`.
      return "unavailable";
    default:
      return "unavailable";
  }
}
