import { randomUUID } from "node:crypto";
import {
  addUpload,
  checkUpload,
  getJourney,
  getPageData,
  type JourneyState,
  type PageDefinition,
  removeUpload,
  type UploadRejection
} from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import { createJourneyPage, renderJourneyPage, uploadView } from "../../journey/journey-page.js";

const ID = "ajuploadsupporting";
const FIELD = "ajuploadsupporting_multiupload_1";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §6. The file-count line states a
// REMAINING count rather than the cap, as the captured page does — an applicant with nine files
// attached needs to know they can add one more, not that the limit is ten.
const en = {
  title: "Upload your supporting documents",
  fields: {
    ajuploadsupporting_multiupload_1: {
      // Not the page heading: the h1 is the page title, rendered above the guidance and the file list.
      // See the note in `ajuploadsupporting.njk`.
      label: "Upload a file",
      hint: "Please upload a single file. You will be presented with an option to upload additional files",
      errorMessage: "Select a file to upload"
    }
  },
  quality: "We will only accept clear images of full pages. If you take a photograph, please make sure all four corners of each page are visible.",
  returning: "If you leave and come back to your application, you will need to choose your files again. Your other answers are saved.",
  formatsHeading: "Document formats",
  formats: "Accepted: pdf (.pdf), images (.jpg, .jpeg, .png), MS Word (.doc, .docx)",
  namingHeading: "How to name documents",
  naming: "When you save your documents, you must name them clearly, for example 'Marriage certificate' or 'Proof of citizenship'.",
  remaining: (count: number) => `You can add ${count} more files (maximum 7MB per file)`,
  filesHeading: "Files you have added",
  uploadButton: "Upload file",
  removeButton: "Remove",
  rejections: {
    "too-large": "The file must be smaller than 7MB",
    "disallowed-type": "The file must be a PDF, JPG, PNG or Word document",
    "too-many-files": "You cannot add any more files. Remove one to add another.",
    empty: "Select a file to upload",
    unreadable: "There was a problem with the file you chose. Try uploading it again."
  }
};

const cy: typeof en = {
  title: "Uwchlwythwch eich dogfennau ategol",
  fields: {
    ajuploadsupporting_multiupload_1: {
      label: "Uwchlwytho ffeil",
      hint: "Uwchlwythwch un ffeil. Cyflwynir opsiwn i chi uwchlwytho ffeiliau ychwanegol",
      errorMessage: "Dewiswch ffeil i'w huwchlwytho"
    }
  },
  quality:
    "Dim ond delweddau clir o dudalennau cyfan y byddwn yn eu derbyn. Os ydych yn tynnu ffotograff, gwnewch yn siŵr bod pedair cornel pob tudalen yn weladwy.",
  returning: "Os byddwch yn gadael ac yn dychwelyd at eich cais, bydd angen i chi ddewis eich ffeiliau eto. Mae eich atebion eraill wedi'u cadw.",
  formatsHeading: "Fformatau dogfennau",
  formats: "Yn cael eu derbyn: pdf (.pdf), delweddau (.jpg, .jpeg, .png), MS Word (.doc, .docx)",
  namingHeading: "Sut i enwi dogfennau",
  naming: "Pan fyddwch yn cadw eich dogfennau, rhaid i chi eu henwi'n glir, er enghraifft 'Tystysgrif priodas' neu 'Prawf o ddinasyddiaeth'.",
  remaining: (count: number) => `Gallwch ychwanegu ${count} ffeil arall (uchafswm o 7MB fesul ffeil)`,
  filesHeading: "Ffeiliau yr ydych wedi'u hychwanegu",
  uploadButton: "Uwchlwytho ffeil",
  removeButton: "Dileu",
  rejections: {
    "too-large": "Rhaid i'r ffeil fod yn llai na 7MB",
    "disallowed-type": "Rhaid i'r ffeil fod yn ddogfen PDF, JPG, PNG neu Word",
    "too-many-files": "Ni allwch ychwanegu mwy o ffeiliau. Dilëwch un i ychwanegu un arall.",
    empty: "Dewiswch ffeil i'w huwchlwytho",
    unreadable: "Roedd problem gyda'r ffeil a ddewisoch. Ceisiwch ei huwchlwytho eto."
  }
};

export const { GET, POST } = createJourneyPage(
  ID,
  { en, cy },
  {
    view: ({ state, copy }) => bodyCopy(copy, state),

    /**
     * A request to this page is one of three things, and only the third is "validate and continue".
     *
     * Attaching and withdrawing a file both end in a redirect back to this page rather than a render,
     * so a browser reload does not re-attach the file the applicant just added.
     */
    post: ({ req, res, page, copy }) => {
      const offered = offeredFile(req);
      const state = getJourney(req.session);
      const held = state.uploads?.[FIELD]?.length ?? 0;

      if (offered.rejection) {
        reject({ req, res, page, copy }, copy.rejections[offered.rejection]);
        return true;
      }

      if (offered.file) {
        const rejection = checkUpload({ name: offered.file.originalname, mimeType: offered.file.mimetype, size: offered.file.size }, held);
        if (rejection) {
          reject({ req, res, page, copy }, copy.rejections[rejection]);
          return true;
        }

        // Metadata only, and the bytes are DISCARDED here rather than forwarded — nothing calls the
        // adapter's `uploadDocument` yet. This app has no store, and a session holding ten 7MB buffers is
        // not one. See `HeldFile` in the lib, and the outstanding item in plan 01.
        addUpload(state, FIELD, {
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
        removeUpload(state, FIELD, remove);
        res.redirect(303, backToThisPage(page, state));
        return true;
      }

      // "Upload file" pressed with nothing chosen. Falling through would silently continue the journey
      // on the strength of files already held, which is not what the applicant asked for.
      if (req.body?.intent === "upload") {
        reject({ req, res, page, copy }, copy.rejections.empty);
        return true;
      }

      return false;
    }
  }
);

/**
 * Where an attach or a remove redirects back to — this page, keeping any pending change marker.
 *
 * This is the only page in the service whose POST redirects to ITSELF, and the marker has to be
 * re-stated on the way: the following GET runs `noteChangeLink`, which clears the pending return
 * target whenever the query string does not carry `change`. Without this, an applicant who reached the
 * page from a check-answers change link, attached a file and pressed Continue was marched forward
 * through the rest of the tail instead of being returned to the summary, and lost the back link to it.
 */
function backToThisPage(page: PageDefinition, state: JourneyState): string {
  return state.returnTo ? `${page.path}?change=1` : page.path;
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
function offeredFile(req: Request): { file?: Express.Multer.File; rejection?: UploadRejection } {
  if (req.uploadRejection) return { rejection: req.uploadRejection };

  const files = Array.isArray(req.files) ? req.files : [];
  return { file: files.find((file) => file.fieldname.includes(FIELD)) };
}

/**
 * Re-render with an error summary anchored to the file input.
 *
 * A refused file is a 200 with an error summary, never a redirect: the conformance harness reads a 3xx
 * from this page as "the file was accepted", and so would the applicant.
 */
function reject(context: RejectContext, text: string): void {
  renderJourneyPage(
    context.res,
    ID,
    { ...getPageData(context.page, context.req.session), errors: [{ text, href: `#${FIELD}` }], fieldErrors: { [FIELD]: { text } } },
    bodyCopy(context.copy, getJourney(context.req.session))
  );
}

/**
 * Everything the template reads beyond the fields: the body copy, the held-file list and the remaining
 * count.
 *
 * One function for both the GET and a refusal, so a refused upload re-renders the same page the
 * applicant was looking at. Building it twice is how a rejection ends up on a page with no file list.
 *
 * The copy is listed rather than spread, because spreading would put `remaining` — a FUNCTION — into
 * the view model, and Nunjucks renders a function as its source without complaining.
 */
function bodyCopy(copy: typeof en, state: JourneyState): Record<string, unknown> {
  const uploads = uploadView(state, FIELD);

  return {
    ...uploads,
    remainingText: copy.remaining(uploads.remaining),
    quality: copy.quality,
    returning: copy.returning,
    formatsHeading: copy.formatsHeading,
    formats: copy.formats,
    namingHeading: copy.namingHeading,
    naming: copy.naming,
    filesHeading: copy.filesHeading,
    uploadButton: copy.uploadButton,
    removeButton: copy.removeButton
  };
}

interface RejectContext {
  req: Request;
  res: Response;
  /** This request's definition, with the applicant's language already merged in. */
  page: PageDefinition;
  copy: typeof en;
}
