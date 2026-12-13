/**
 * The POST and view of a journey page that holds files: `/ajuploadsupporting` and the consent letter page.
 *
 * Written once so the two pages cannot drift apart in how they attach, withdraw and refuse a file. Lives
 * outside `pages/` deliberately: `simple-router` mounts every `.ts` file under `pages/` as a route.
 */
import { randomUUID } from "node:crypto";
import {
  addUpload,
  checkUpload,
  getJourney,
  getPageData,
  type JourneyState,
  type PageCopy,
  type PageDefinition,
  removeUpload,
  type UploadRejection
} from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { type JourneyPageOptions, renderJourneyPage, uploadView } from "./journey-page.js";

/**
 * Options for `createJourneyPage` on the upload page `id`, whose one `multiupload` field is `field`.
 *
 * A request to such a page is one of three things, and only the third is "validate and continue".
 * Attaching and withdrawing a file both end in a redirect back to the page rather than a render, so a
 * browser reload does not re-attach the file the applicant just added.
 */
export function uploadPage<C extends UploadPageCopy>(id: string, field: string): JourneyPageOptions<C> {
  return {
    view: ({ state, copy }) => bodyCopy(copy, state, field),

    post: ({ req, res, page, copy }) => {
      const context = { id, field, req, res, page, copy };
      const offered = offeredFile(req, field);
      const state = getJourney(req.session);
      const held = state.uploads?.[field]?.length ?? 0;

      if (offered.rejection) {
        reject(context, copy.rejections[offered.rejection]);
        return true;
      }

      if (offered.file) {
        const rejection = checkUpload({ name: offered.file.originalname, mimeType: offered.file.mimetype, size: offered.file.size }, held);
        if (rejection) {
          reject(context, copy.rejections[rejection]);
          return true;
        }

        // Metadata only, and the bytes are DISCARDED here rather than forwarded — nothing calls the
        // adapter's `uploadDocument` yet. This app has no store, and a session holding ten 7MB buffers is
        // not one. See `HeldFile` in the lib, and the outstanding item in plan 01.
        addUpload(state, field, {
          id: randomUUID(),
          name: offered.file.originalname,
          mimeType: offered.file.mimetype,
          size: offered.file.size
        });
        res.redirect(303, backToThisPage(page, state));
        return true;
      }

      const remove = req.body?.remove;
      if (typeof remove === "string" && remove !== "") {
        removeUpload(state, field, remove);
        res.redirect(303, backToThisPage(page, state));
        return true;
      }

      // "Upload file" pressed with nothing chosen. Falling through would silently continue the journey
      // on the strength of files already held, which is not what the applicant asked for.
      if (req.body?.intent === "upload") {
        reject(context, copy.rejections.empty);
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

/**
 * Re-render with an error summary anchored to the file input.
 *
 * A refused file is a 200 with an error summary, never a redirect: the conformance harness reads a 3xx
 * from this page as "the file was accepted", and so would the applicant.
 */
function reject(context: RejectContext, text: string): void {
  const { id, field, req, res, page, copy } = context;
  renderJourneyPage(
    res,
    id,
    { ...getPageData(page, req.session), errors: [{ text, href: `#${field}` }], fieldErrors: { [field]: { text } } },
    bodyCopy(copy, getJourney(req.session), field)
  );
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
}

interface RejectContext {
  id: string;
  field: string;
  req: Request;
  res: Response;
  /** This request's definition, with the applicant's language already merged in. */
  page: PageDefinition;
  copy: UploadPageCopy;
}
