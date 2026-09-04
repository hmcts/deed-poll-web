import { randomUUID } from "node:crypto";
import {
  addUpload,
  checkUpload,
  getJourney,
  getPageData,
  type JourneyState,
  MAX_UPLOAD_BYTES,
  type PageDefinition,
  removeUpload,
  type UploadRejection
} from "@hmcts/deed-poll-journey";
import type { Request, Response } from "express";
import multer from "multer";
import { createJourneyPage, renderJourneyPage, uploadView } from "../../journey/journey-page.js";

const ID = "ajuploadsupporting";
const FIELD = "ajuploadsupporting_multiupload_1";

/**
 * Parse one file per request, in memory, with the size cap one byte above the documented limit.
 *
 * One byte above so a file AT the cap reaches `checkUpload` and is accepted, while the first byte over
 * trips multer and is reported as an ordinary form error. Leaving the cap off entirely would buffer
 * whatever was sent; setting it exactly at the cap would reject a legitimate 7,340,032-byte file.
 *
 * `.any()` rather than `.single()`: a request naming its file part something unexpected then yields no
 * file rather than a `LIMIT_UNEXPECTED_FILE` error, which would surface as a 500.
 */
const parseMultipart = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: MAX_UPLOAD_BYTES + 1, files: 1 }
}).any();

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §6. The file-count line states a
// REMAINING count rather than the cap, as the captured page does — an applicant with nine files
// attached needs to know they can add one more, not that the limit is ten.
const en = {
  title: "Upload your supporting documents",
  fields: {
    ajuploadsupporting_multiupload_1: {
      label: "Upload your supporting documents",
      legendIsPageHeading: true,
      hint: "Please upload a single file. You will be presented with an option to upload additional files",
      errorMessage: "Select a file to upload"
    }
  },
  quality: "We will only accept clear images of full pages. If you take a photograph, please make sure all four corners of each page are visible.",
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
    empty: "Select a file to upload"
  }
};

const cy: typeof en = {
  title: "Uwchlwythwch eich dogfennau ategol",
  fields: {
    ajuploadsupporting_multiupload_1: {
      label: "Uwchlwythwch eich dogfennau ategol",
      legendIsPageHeading: true,
      hint: "Uwchlwythwch un ffeil. Cyflwynir opsiwn i chi uwchlwytho ffeiliau ychwanegol",
      errorMessage: "Dewiswch ffeil i'w huwchlwytho"
    }
  },
  quality:
    "Dim ond delweddau clir o dudalennau cyfan y byddwn yn eu derbyn. Os ydych yn tynnu ffotograff, gwnewch yn siŵr bod pedair cornel pob tudalen yn weladwy.",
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
    empty: "Dewiswch ffeil i'w huwchlwytho"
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
    post: async ({ req, res, page, copy }) => {
      const offered = await readOfferedFile(req, res);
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

        // Metadata only. The bytes are forwarded to `deed-poll-api` in plan 01 task 6 — this app has
        // no store, and a session holding ten 7MB buffers is not one. See `HeldFile` in the lib.
        addUpload(state, FIELD, {
          id: randomUUID(),
          name: offered.file.originalname,
          mimeType: offered.file.mimetype,
          size: offered.file.size
        });
        res.redirect(303, page.path);
        return true;
      }

      const remove = req.body?.remove;
      if (typeof remove === "string" && remove !== "") {
        removeUpload(state, FIELD, remove);
        res.redirect(303, page.path);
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
 * The file this request offers, or why it could not be read at all.
 *
 * Multer's own size limit is a stream abort rather than a returned value, so it arrives as an error and
 * has to be mapped back to a rejection code — otherwise an oversized file is a 500 and the applicant
 * sees a server error page for an ordinary mistake on a service that asks for photographs.
 */
function readOfferedFile(req: Request, res: Response): Promise<{ file?: Express.Multer.File; rejection?: UploadRejection }> {
  return new Promise((resolve) => {
    parseMultipart(req, res, (error: unknown) => {
      if (error instanceof multer.MulterError) {
        resolve({ rejection: error.code === "LIMIT_FILE_COUNT" ? "too-many-files" : "too-large" });
        return;
      }

      const files = Array.isArray(req.files) ? req.files : [];
      resolve({ file: files.find((file) => file.fieldname.includes(FIELD)) });
    });
  });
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
