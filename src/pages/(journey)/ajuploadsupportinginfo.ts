import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §6, including the
// second-person/third-person mixing inside the document list ("the applicant is…" alongside "put you in
// danger"). That inconsistency is in the source; rewording it is a copy change, which belongs with the
// rest of the D1–D10 fixes in plan 03 and not smuggled in under a port.
const en = {
  title: "Supporting documents for an adult",
  intro: "Upload the applicant's supporting documents on the next page. Ensure the following documents are uploaded (if applicable):",
  documents: [
    // D7: the captured wording opens in the third person ("the applicant is") and finishes in the
    // second ("your birth certificate", "your certificate of naturalisation"), in one sentence. Made
    // consistently third person to match every other item on this page and the intro above, rather than
    // the other way round: this page is reached by the person filling the form in on someone's behalf as
    // well as by the applicant themselves, so "the applicant" is the reading that is never wrong.
    "evidence that the applicant is a British, Commonwealth or British dependent territories citizen. This could be a copy of the applicant's birth certificate, an in date and valid passport or the applicant's certificate of naturalisation (driving licences will not be accepted)",
    "signed consent letter from the applicant's spouse/partner (if married or in a civil partnership)",
    "a copy of the applicant's marriage or civil partnership certificate (if married or in a civil partnership)",
    "adoption documents (if adopted)",
    "a copy of divorce papers (decree absolute or final order) (if divorced)",
    "a copy of a certified death certificate (if widowed)",
    // The journey now asks what the court should consider, so this no longer asks for a written request
    // (`docs/plans/completed/20261218-citizen-court-consideration.md`, decision 8).
    "if you think publishing your name change in The Gazette will put you in danger, you can tell us about it later in this application"
  ],
  translationsHeading: "Translations",
  translations:
    "If any of the documents are not in English or Welsh, please ensure you upload a certified translation of the document as well as a copy of the original document itself. Translations must be written by a certified translator.",
  privacy: "We process and protect all documents uploaded in accordance with our privacy policy."
};

const cy: typeof en = {
  title: "Dogfennau ategol ar gyfer oedolyn",
  intro: "Uwchlwythwch ddogfennau ategol y ceisydd ar y dudalen nesaf. Sicrhewch fod y dogfennau canlynol yn cael eu huwchlwytho (os yw'n berthnasol):",
  documents: [
    // D7, matching the English above: "o'ch" and "eich" (second person) become "y ceisydd" (third),
    // so the sentence does not change person halfway through. Machine-drafted, like the rest of this
    // repo's `cy`; Welsh review is tracked separately.
    "tystiolaeth bod y ceisydd yn ddinesydd Prydeinig, y Gymanwlad neu diriogaethau dibynnol Prydain. Gallai hyn fod yn gopi o dystysgrif geni'r ceisydd, pasbort dilys sydd mewn dyddiad, neu dystysgrif brodori'r ceisydd (ni fydd trwyddedau gyrru yn cael eu derbyn)",
    "llythyr caniatâd wedi'i lofnodi gan briod/partner y ceisydd (os yw'n briod neu mewn partneriaeth sifil)",
    "copi o dystysgrif priodas neu bartneriaeth sifil y ceisydd (os yw'n briod neu mewn partneriaeth sifil)",
    "dogfennau mabwysiadu (os cafodd ei fabwysiadu)",
    "copi o bapurau ysgariad (archddyfarniad absoliwt neu orchymyn terfynol) (os yw wedi ysgaru)",
    "copi o dystysgrif marwolaeth ardystiedig (os yw'n weddw)",
    // TODO(welsh): English placeholder until translated.
    "if you think publishing your name change in The Gazette will put you in danger, you can tell us about it later in this application"
  ],
  translationsHeading: "Cyfieithiadau",
  translations:
    "Os nad yw unrhyw un o'r dogfennau yn Gymraeg nac yn Saesneg, sicrhewch eich bod yn uwchlwytho cyfieithiad ardystiedig o'r ddogfen ynghyd â chopi o'r ddogfen wreiddiol ei hun. Rhaid i gyfieithiadau gael eu hysgrifennu gan gyfieithydd ardystiedig.",
  privacy: "Rydym yn prosesu ac yn diogelu pob dogfen a uwchlwythir yn unol â'n polisi preifatrwydd."
};

export const { GET, POST } = createJourneyPage("ajuploadsupportinginfo", { en, cy }, { view: ({ copy }) => copy });
