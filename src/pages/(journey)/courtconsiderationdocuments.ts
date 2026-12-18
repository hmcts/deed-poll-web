import { createJourneyPage } from "../../journey/journey-page.js";
import { type UploadPageCopy, uploadPage } from "../../journey/upload-page.js";

const ID = "courtconsiderationdocuments";
const FIELD = "courtconsiderationdocuments_multiupload_1";

// A first version of the copy for the business to review (`docs/plans/completed/20261218-citizen-court-consideration.md`,
// decision 4). The label, limits, refusals and format line are the other upload pages', with their Welsh.
const en = {
  title: "Upload evidence for your request to the court",
  fields: {
    courtconsiderationdocuments_multiupload_1: {
      label: "Upload a file",
      hint: "This is optional. You can continue without uploading anything.",
      errorMessage: "Select a file to upload"
    }
  },
  body: {
    intro: "Upload anything that supports what you have told us, for example a court order, a police report or a letter from a support worker.",
    formatsHeading: "Document formats",
    formats: "You can upload PDF, JPG, PNG, TIFF or Word (.docx) files.",
    filesHeading: "Files you have added",
    uploadButton: "Upload file",
    removeButton: "Remove"
  },
  remaining: (count: number) => `You can add ${count} more files (maximum 7MB per file)`,
  rejections: {
    "too-large": "The file must be smaller than 7MB",
    "disallowed-type": "The file must be a PDF, JPG, PNG, TIFF or Word (.docx) file",
    "too-many-files": "You cannot add any more files. Remove one to add another.",
    empty: "Select a file to upload",
    unreadable: "There was a problem with the file you chose. Try uploading it again.",
    "unreadable-content": "The selected file could not be checked. Upload a PDF, JPG, PNG, TIFF or Word (.docx) file that is not password protected.",
    "storage-limit": "You have uploaded as much as you can for your applications. Remove a file you do not need, or delete an application you are not using.",
    "upload-unavailable": "Sorry, we cannot accept files at the moment. Try again later."
  },
  removeFailed: "We could not remove the file. Try again."
} satisfies UploadPageCopy;

// The strings shared with the other upload pages carry their Welsh. The rest are English placeholders.
const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Upload evidence for your request to the court",
  fields: {
    courtconsiderationdocuments_multiupload_1: {
      label: "Uwchlwytho ffeil",
      // TODO(welsh): English placeholder until translated.
      hint: "This is optional. You can continue without uploading anything.",
      errorMessage: "Dewiswch ffeil i'w huwchlwytho"
    }
  },
  body: {
    // TODO(welsh): English placeholder until translated.
    intro: "Upload anything that supports what you have told us, for example a court order, a police report or a letter from a support worker.",
    formatsHeading: "Fformatau dogfennau",
    // TODO(welsh): English placeholder until translated.
    formats: "You can upload PDF, JPG, PNG, TIFF or Word (.docx) files.",
    filesHeading: "Ffeiliau yr ydych wedi'u hychwanegu",
    uploadButton: "Uwchlwytho ffeil",
    removeButton: "Dileu"
  },
  remaining: (count: number) => `Gallwch ychwanegu ${count} ffeil arall (uchafswm o 7MB fesul ffeil)`,
  rejections: {
    "too-large": "Rhaid i'r ffeil fod yn llai na 7MB",
    // TODO(welsh): English placeholder until translated.
    "disallowed-type": "The file must be a PDF, JPG, PNG, TIFF or Word (.docx) file",
    "too-many-files": "Ni allwch ychwanegu mwy o ffeiliau. Dilëwch un i ychwanegu un arall.",
    empty: "Dewiswch ffeil i'w huwchlwytho",
    unreadable: "Roedd problem gyda'r ffeil a ddewisoch. Ceisiwch ei huwchlwytho eto.",
    // TODO(welsh): English placeholder until translated.
    "unreadable-content": "The selected file could not be checked. Upload a PDF, JPG, PNG, TIFF or Word (.docx) file that is not password protected.",
    // TODO(welsh): English placeholder until translated.
    "storage-limit": "You have uploaded as much as you can for your applications. Remove a file you do not need, or delete an application you are not using.",
    // TODO(welsh): English placeholder until translated.
    "upload-unavailable": "Sorry, we cannot accept files at the moment. Try again later."
  },
  // TODO(welsh): English placeholder until translated.
  removeFailed: "We could not remove the file. Try again."
};

// On the minor route what the parent has told us is about the minor.
const minorEn = {
  body: {
    intro: "Upload anything that supports what you have told us about the minor, for example a court order, a police report or a letter from a support worker."
  }
};

// TODO(welsh): English placeholder until translated.
const minorCy = {
  body: {
    intro: "Upload anything that supports what you have told us about the minor, for example a court order, a police report or a letter from a support worker."
  }
};

export const { GET, POST } = createJourneyPage(ID, { en, cy }, { ...uploadPage(FIELD), minorCopy: { en: minorEn, cy: minorCy } });
