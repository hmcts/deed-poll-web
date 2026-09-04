import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §6, including the
// second-person/third-person mixing inside the document list ("the applicant is…" alongside "put you in
// danger"). That inconsistency is in the source; rewording it is a copy change, which belongs with the
// rest of the D1–D10 fixes in plan 03 and not smuggled in under a port.
const en = {
  title: "Supporting documents for an adult",
  intro: "Upload the applicant's supporting documents on the next page. Ensure the following documents are uploaded (if applicable):",
  documents: [
    "evidence that the applicant is a British, Commonwealth or British dependent territories citizen. This could be a copy of your birth certificate, an in date and valid passport or your certificate of naturalisation (driving licences will not be accepted)",
    "signed consent letter from the applicant's spouse/partner (if married or in a civil partnership)",
    "a copy of the applicant's marriage or civil partnership certificate (if married or in a civil partnership)",
    "adoption documents (if adopted)",
    "a copy of divorce papers (decree absolute or final order) (if divorced)",
    "a copy of a certified death certificate (if widowed)",
    "if you think publishing your name change in The Gazette will put you in danger you should include a request for your details not to be published, explaining why this will put you in danger"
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
    "tystiolaeth bod y ceisydd yn ddinesydd Prydeinig, y Gymanwlad neu diriogaethau dibynnol Prydain. Gallai hyn fod yn gopi o'ch tystysgrif geni, pasbort dilys sydd mewn dyddiad, neu eich tystysgrif brodori (ni fydd trwyddedau gyrru yn cael eu derbyn)",
    "llythyr caniatâd wedi'i lofnodi gan briod/partner y ceisydd (os yw'n briod neu mewn partneriaeth sifil)",
    "copi o dystysgrif priodas neu bartneriaeth sifil y ceisydd (os yw'n briod neu mewn partneriaeth sifil)",
    "dogfennau mabwysiadu (os cafodd ei fabwysiadu)",
    "copi o bapurau ysgariad (archddyfarniad absoliwt neu orchymyn terfynol) (os yw wedi ysgaru)",
    "copi o dystysgrif marwolaeth ardystiedig (os yw'n weddw)",
    "os ydych yn meddwl y bydd cyhoeddi eich newid enw yn The Gazette yn eich rhoi mewn perygl, dylech gynnwys cais i beidio â chyhoeddi eich manylion, gan egluro pam y bydd hyn yn eich rhoi mewn perygl"
  ],
  translationsHeading: "Cyfieithiadau",
  translations:
    "Os nad yw unrhyw un o'r dogfennau yn Gymraeg nac yn Saesneg, sicrhewch eich bod yn uwchlwytho cyfieithiad ardystiedig o'r ddogfen ynghyd â chopi o'r ddogfen wreiddiol ei hun. Rhaid i gyfieithiadau gael eu hysgrifennu gan gyfieithydd ardystiedig.",
  privacy: "Rydym yn prosesu ac yn diogelu pob dogfen a uwchlwythir yn unol â'n polisi preifatrwydd."
};

export const { GET, POST } = createJourneyPage("ajuploadsupportinginfo", { en, cy }, { view: ({ copy }) => copy });
