import { createJourneyPage } from "../../journey/journey-page.js";
import { type UploadPageCopy, uploadPage } from "../../journey/upload-page.js";

const ID = "consentlettertolodgeonbehalfofanadult";
const FIELD = "consentlettertolodgeonbehalfofanadult_multiupload_1";

// Body copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §4.4 and the captured
// `adult-journey/change_name_behalf/Step_3_consent.html`. The label, remaining-count line, limits and
// refusals are `/ajuploadsupporting`'s, because the two pages hold files in exactly the same way.
const en = {
  title: "Consent letter",
  fields: {
    consentlettertolodgeonbehalfofanadult_multiupload_1: {
      label: "Upload a file",
      hint: "Please upload a single file. You will be presented with an option to upload additional files",
      errorMessage: "Select a file to upload"
    }
  },
  body: {
    intro: "If you are applying on behalf of someone who is unable to complete the form, you must upload a copy of a consent letter signed by the applicant.",
    wholeLetter:
      "You must upload a scan or good quality photograph of the whole consent letter. If the letter is more than one page, you must upload every page.",
    quality: "We will only accept clear images of full pages. If you take a photograph, please make sure all four corners of each page are visible.",
    returning: "If you leave and come back to your application, you will need to choose your files again. Your other answers are saved.",
    naming: "Include 'Consent letter' in the name of the documents.",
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

// The strings shared with `/ajuploadsupporting` carry its Welsh. The rest are English placeholders.
const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Consent letter",
  fields: {
    consentlettertolodgeonbehalfofanadult_multiupload_1: {
      label: "Uwchlwytho ffeil",
      hint: "Uwchlwythwch un ffeil. Cyflwynir opsiwn i chi uwchlwytho ffeiliau ychwanegol",
      errorMessage: "Dewiswch ffeil i'w huwchlwytho"
    }
  },
  body: {
    // TODO(welsh): English placeholder until translated.
    intro: "If you are applying on behalf of someone who is unable to complete the form, you must upload a copy of a consent letter signed by the applicant.",
    // TODO(welsh): English placeholder until translated.
    wholeLetter:
      "You must upload a scan or good quality photograph of the whole consent letter. If the letter is more than one page, you must upload every page.",
    quality:
      "Dim ond delweddau clir o dudalennau cyfan y byddwn yn eu derbyn. Os ydych yn tynnu ffotograff, gwnewch yn siŵr bod pedair cornel pob tudalen yn weladwy.",
    returning: "Os byddwch yn gadael ac yn dychwelyd at eich cais, bydd angen i chi ddewis eich ffeiliau eto. Mae eich atebion eraill wedi'u cadw.",
    // TODO(welsh): English placeholder until translated.
    naming: "Include 'Consent letter' in the name of the documents.",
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

export const { GET, POST } = createJourneyPage(ID, { en, cy }, uploadPage(FIELD));
