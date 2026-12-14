/**
 * The POST and view of a journey page that holds files: `/ajuploadsupporting` and the consent letter page.
 *
 * Written once so the two pages cannot drift apart in how they attach, withdraw and refuse a file. Attaching sends the
 * bytes to deed-poll-api and holds only the metadata and the api's id; withdrawing deletes the file there first
 * (`docs/plans/20261214-citizen-5b-web-evidence-uploads.md`). Lives outside `pages/` deliberately: `simple-router`
 * mounts every `.ts` file under `pages/` as a route.
 */
import { type ApiError, deleteDocument, uploadDocument } from "@hmcts/deed-poll-api-client";
import {
  addUpload,
  checkUpload,
  getJourney,
  getPageData,
  type JourneyState,
  type PageCopy,
  type PageDefinition,
  removeUpload,
  setApplicationId,
  type UploadRejection
} from "@hmcts/deed-poll-journey";
import type { Request } from "express";
import { apiConfig } from "../api/deed-poll-api.js";
import { signedInCitizen } from "../auth/citizen-session.js";
import { respondToDraftFailure } from "./draft-failure.js";
import { openDraftUploads } from "./draft-session.js";
import { type JourneyPageOptions, renderJourneyPage, uploadView } from "./journey-page.js";

/**
 * Options for `createJourneyPage` on an upload page, whose one `multiupload` field is `field`.
 *
 * A request to such a page is one of three things, and only the third is "validate and continue".
 * Attaching and withdrawing a file both end in a redirect back to the page rather than a render, so a
 * browser reload does not re-attach the file the applicant just added.
 */
export function uploadPage<C extends UploadPageCopy>(field: string): JourneyPageOptions<C> {
  return {
    // Files left unknown, as a failed read at the sign-in resume leaves them, are read before the page is drawn or a
    // file counted: a list drawn empty while the api holds files has the citizen attach the same evidence twice (plan
    // 5b decision 3). A failed read here is the draft-failure page, never an empty list.
    load: async (req) => (getJourney(req.session).uploads === undefined ? openDraftUploads(req) : { ok: true }),

    view: ({ state, copy }) => bodyCopy(copy, state, field),

    post: async ({ req, res, page, copy }) => {
      // Re-render with an error summary anchored to the file input. A refused file is a 200, never a redirect:
      // the conformance harness reads a 3xx from this page as "the file was accepted", and so would the applicant.
      const reject = (text: string): void =>
        renderJourneyPage(
          res,
          page.id,
          { ...getPageData(page, req.session), errors: [{ text, href: `#${field}` }], fieldErrors: { [field]: { text } } },
          bodyCopy(copy, getJourney(req.session), field)
        );
      const offered = offeredFile(req, field);
      const state = getJourney(req.session);
      const held = state.uploads?.[field]?.length ?? 0;

      if (offered.rejection) {
        reject(copy.rejections[offered.rejection]);
        return true;
      }

      if (offered.file) {
        const rejection = checkUpload({ name: offered.file.originalname, mimeType: offered.file.mimetype, size: offered.file.size }, held);
        if (rejection) {
          reject(copy.rejections[rejection]);
          return true;
        }

        // The bytes go to the api as the file is attached and are not kept here. Only the api's id makes a held file
        // evidence, so nothing is held until the api has stored it (plan 5b decisions 1 and 7).
        const draft = openDraftFor(req);
        if (!draft) {
          await respondToDraftFailure("session-over", req, res);
          return true;
        }

        const stored = await uploadDocument(
          draft.id,
          { field, name: offered.file.originalname, mimeType: offered.file.mimetype, bytes: offered.file.buffer },
          draft.accessToken,
          apiConfig()
        );
        if (!stored.ok) {
          if (stored.error.kind === "unauthorized") await respondToDraftFailure("session-over", req, res);
          else if (stored.error.kind === "not-found") {
            // Expired or deleted, as on every other draft call: the id names nothing, so it is forgotten.
            setApplicationId(state, undefined);
            await respondToDraftFailure("gone", req, res);
          } else if (isUnsettled(stored.error)) {
            // The api may have stored the file and only the answer was lost, and every attempt sends a new
            // Idempotency-Key, so a retry cannot claim it. Its list is the truth: read it, so a file it holds is shown
            // and can be removed rather than filed unseen. A failed read leaves the files unknown, which the next
            // load reads again and the submit path refuses. A store that finishes after this read is still missed
            // here; it is listed when check your answers or the next opening of the draft reads the list.
            const before = new Set((state.uploads?.[field] ?? []).map((file) => file.id));
            const listed = await openDraftUploads(req);
            if (!listed.ok) {
              delete getJourney(req.session).uploads;
              await respondToDraftFailure(listed.failure, req, res);
            } else if ((getJourney(req.session).uploads?.[field] ?? []).some((file) => !before.has(file.id))) {
              // A file this field did not hold is now listed: most likely this one, so it is shown as attached rather
              // than under "cannot accept files". If it is another window's, the citizen sees it in the list either way.
              res.redirect(303, backToThisPage(page, state));
            } else reject(copy.rejections[uploadRefusal(stored.error)]);
          } else reject(copy.rejections[uploadRefusal(stored.error)]);
          return true;
        }

        addUpload(state, field, {
          id: stored.data.id,
          documentId: stored.data.id,
          name: stored.data.name,
          mimeType: stored.data.mimeType,
          size: stored.data.sizeBytes
        });
        res.redirect(303, backToThisPage(page, state));
        return true;
      }

      const remove = req.body?.remove;
      if (typeof remove === "string" && remove !== "") {
        const removed = await withdraw(req, field, remove);
        if (removed === "session-over") {
          await respondToDraftFailure("session-over", req, res);
          return true;
        }
        if (removed === "failed") {
          reject(copy.removeFailed);
          return true;
        }

        removeUpload(state, field, remove);
        res.redirect(303, backToThisPage(page, state));
        return true;
      }

      // "Upload file" pressed with nothing chosen. Falling through would silently continue the journey
      // on the strength of files already held, which is not what the applicant asked for.
      if (req.body?.intent === "upload") {
        reject(copy.rejections.empty);
        return true;
      }

      return false;
    }
  };
}

/**
 * Everything the template reads beyond the fields: the body copy, the held-file list and the remaining
 * count.
 *
 * One function for both the GET and a refusal, so a refused upload re-renders the same page the
 * applicant was looking at. Building it twice is how a rejection ends up on a page with no file list.
 *
 * `remaining` is called rather than spread, because it is a FUNCTION and Nunjucks renders a function as its
 * source without complaining. The body strings sit under `body` so they cannot overwrite `title`.
 */
function bodyCopy(copy: UploadPageCopy, state: JourneyState, field: string): Record<string, unknown> {
  const uploads = uploadView(state, field);

  return {
    ...uploads,
    ...copy.body,
    remainingText: copy.remaining(uploads.remaining)
  };
}

/**
 * The file this request offers, or why it could not be read at all.
 *
 * Both come off the request: `security/parse-multipart.ts` parses the body — and maps multer's stream
 * abort to a rejection code — before anything here runs, because the CSRF token is a field of that same
 * body and has to be checked before this page is reached.
 *
 * The part name is matched by SUBSTRING, because the field is posted inside the captured service's
 * `answers[...]` envelope.
 */
function offeredFile(req: Request, field: string): { file?: Express.Multer.File; rejection?: UploadRejection } {
  if (req.uploadRejection) return { rejection: req.uploadRejection };

  const files = Array.isArray(req.files) ? req.files : [];
  return { file: files.find((file) => file.fieldname.includes(field)) };
}

/** The open draft and the citizen's bearer, or nothing when either is missing: the session is over. */
function openDraftFor(req: Request): { id: string; accessToken: string } | undefined {
  const id = getJourney(req.session).applicationId;
  const accessToken = signedInCitizen(req.session)?.accessToken;
  return id && accessToken ? { id, accessToken } : undefined;
}

/**
 * Whether a failed upload leaves it unknown if the api stored the file: no answer, a lost one, or one this app could not
 * read. A refusal with its own code, a 413, an `auth` failure (no S2S token, so nothing was sent) and uploads switched
 * off each say nothing was stored. `unauthorized` and `not-found` are answered before this is asked.
 */
function isUnsettled(error: ApiError): boolean {
  if (error.kind === "unavailable") return error.code !== "DOCUMENT_UPLOAD_UNAVAILABLE";
  return error.kind === "timeout" || error.kind === "invalid-response" || error.kind === "unknown";
}

/**
 * The page's word for an api refusal (plan 5b decision 5). The api's own text is never shown. What is not one of the
 * documented refusals is logged by its kind and code only, which name no file, no applicant and no id.
 */
function uploadRefusal(error: ApiError): UploadRejection {
  if (error.kind === "validation") {
    switch (error.code) {
      case "DOCUMENT_TYPE":
        return "disallowed-type";
      case "DOCUMENT_TOO_LARGE":
        return "too-large";
      case "DOCUMENT_EMPTY":
        return "empty";
      case "DOCUMENT_CONTENT":
        return "unreadable-content";
    }
  }

  // A 413 is a body the api's own request limit refused before reading its code: a file too large either way.
  if (error.kind === "too-large") return "too-large";

  if (error.kind === "conflict") {
    switch (error.code) {
      case "DOCUMENT_LIMIT_FIELD":
        return "too-many-files";
      case "DOCUMENT_LIMIT_DRAFT":
      case "DOCUMENT_LIMIT_CITIZEN":
        return "storage-limit";
      case "DOCUMENT_CAPACITY":
        return "upload-unavailable";
    }
  }

  if (error.kind !== "unavailable" && error.kind !== "timeout") {
    console.error(`upload refused: ${error.kind}${error.code ? ` ${error.code}` : ""}`);
  }
  return "upload-unavailable";
}

/**
 * Delete a held file at the api before it is forgotten here (plan 5b decision 2). A 404 is a file the api no longer
 * holds, which is what was asked. An id this page does not hold is a duplicate removal, and one with no `documentId`
 * never reached the api: both are only forgotten.
 */
async function withdraw(req: Request, field: string, id: string): Promise<"removed" | "failed" | "session-over"> {
  const file = getJourney(req.session).uploads?.[field]?.find((held) => held.id === id);
  if (!file?.documentId) return "removed";

  const draft = openDraftFor(req);
  if (!draft) return "session-over";

  const deleted = await deleteDocument(draft.id, file.documentId, draft.accessToken, apiConfig());
  if (deleted.ok || deleted.error.kind === "not-found") return "removed";
  return deleted.error.kind === "unauthorized" ? "session-over" : "failed";
}

/**
 * Where an attach or a remove redirects back to — this page, keeping any pending change marker.
 *
 * Upload pages are the only pages in the service whose POST redirects to ITSELF, and the marker has to be
 * re-stated on the way: the following GET runs `noteChangeLink`, which clears the pending return target
 * whenever the query string does not carry `change`. Without this, an applicant who reached the page from a
 * check-answers change link, attached a file and pressed Continue was marched forward through the rest of
 * the tail instead of being returned to the summary, and lost the back link to it.
 */
function backToThisPage(page: PageDefinition, state: JourneyState): string {
  return state.returnTo ? `${page.path}?change=1` : page.path;
}

/** The copy an upload page carries beyond its title and field. */
export interface UploadPageCopy extends PageCopy {
  /** Template locals rendered as they are: the guidance, the file-list heading and the button labels. */
  body: Record<string, string>;
  remaining: (count: number) => string;
  rejections: Record<UploadRejection, string>;
  /** Shown when the api could not delete a file, which stays listed. */
  removeFailed: string;
}
