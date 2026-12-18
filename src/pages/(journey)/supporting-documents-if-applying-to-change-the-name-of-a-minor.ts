import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §6 and the captured
// `minor-journey/Step_10_supporting-documentation.html`, with two changes. The intro names the minor rather
// than "the applicant", which the minor journey never otherwise says (D6). The Supporting documents list
// gains the citizenship evidence item, verbatim from `minor-journey-nationality-redesign.md` §4.3 (MIN-5):
// the service records the minor's citizenship and otherwise asks for nothing to support it.
//
// The court order stays a guidance line, as captured: the journey asks no question about it (D8). The Gazette line
// points at the court-consideration question instead of asking for a written request. The captured double space
// after "responsibility" is dropped.
const en = {
  title: "Supporting documents for a minor",
  intro: "Upload the minor's supporting documents on the next page.",
  documentsHeading: "Supporting documents",
  documentsIntro: "Ensure the following documents are uploaded (if applicable):",
  documents: [
    "birth certificate",
    "evidence that the minor is a British citizen, a citizen of a British overseas territory, or a Commonwealth citizen. This could be the minor's birth certificate (which you are asked for above), the minor's in-date passport, or the minor's certificate of naturalisation or registration. Driving licences will not be accepted.",
    "adoption documents (if the child is adopted)",
    "if one person with parental responsibility has not provided consent, you must include a court order from your local family court",
    // The journey now asks what the court should consider (`docs/plans/completed/20261218-citizen-court-consideration.md`,
    // decision 8), so this no longer asks for a written request.
    "if you think publishing the minor's name change in The Gazette will put the minor in danger, you can tell us about it later in this application"
  ],
  statusHeading: "Marital or relationship status of parent",
  statusIntro: "You may also need other documentation depending on your marital or relationship status:",
  statusDocuments: [
    "if you are widowed, include your spouse's death certificate",
    "if you are divorced, include a copy of the decree absolute or final order",
    "if your last name on the minor's birth certificate is not the same as your current last name, you must send us a photocopy of your proof of name change",
    "if you are in a new relationship (married or not married), and are applying to change the minor's name to your new partner's surname, you must send us a letter from your new partner saying that they agree to the minor's name change"
  ],
  translationsHeading: "Translations",
  translations:
    "If any of the documents are not in English or Welsh, please ensure you upload a certified translation of the document as well as a copy of the original document itself. Translations must be written by a certified translator.",
  privacy: "We process and protect all documents uploaded in accordance with our privacy policy."
};

const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Supporting documents for a minor",
  // TODO(welsh): English placeholder until translated.
  intro: "Upload the minor's supporting documents on the next page.",
  // TODO(welsh): English placeholder until translated.
  documentsHeading: "Supporting documents",
  documentsIntro: "Sicrhewch fod y dogfennau canlynol yn cael eu huwchlwytho (os yw'n berthnasol):",
  // TODO(welsh): English placeholders until translated.
  documents: en.documents,
  // TODO(welsh): English placeholder until translated.
  statusHeading: "Marital or relationship status of parent",
  // TODO(welsh): English placeholder until translated.
  statusIntro: "You may also need other documentation depending on your marital or relationship status:",
  // TODO(welsh): English placeholders until translated.
  statusDocuments: en.statusDocuments,
  translationsHeading: "Cyfieithiadau",
  translations:
    "Os nad yw unrhyw un o'r dogfennau yn Gymraeg nac yn Saesneg, sicrhewch eich bod yn uwchlwytho cyfieithiad ardystiedig o'r ddogfen ynghyd â chopi o'r ddogfen wreiddiol ei hun. Rhaid i gyfieithiadau gael eu hysgrifennu gan gyfieithydd ardystiedig.",
  privacy: "Rydym yn prosesu ac yn diogelu pob dogfen a uwchlwythir yn unol â'n polisi preifatrwydd."
};

export const { GET, POST } = createJourneyPage("supporting-documents-if-applying-to-change-the-name-of-a-minor", { en, cy }, { view: ({ copy }) => copy });
