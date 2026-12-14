import { type DerivationReason, deriveCitizenshipSection, getJourney } from "@hmcts/deed-poll-journey";
import { createJourneyPage } from "../../journey/journey-page.js";

// Not a captured page: it is what replaces the `/ajnationalityact` section picker. A derived answer
// must be SHOWN, never silently assumed (NAT-2), with an expandable explanation of how it was reached
// (NAT-3), and an undetermined one must not block submission (NAT-6).
//
// The explanation is assembled from reason CODES the derivation returns, so the sentences are copy in
// this file rather than HTML built inside a lib — which is where the prototype put them, hard-coding
// English into `citizenship-derivation.service.ts`.
const en = {
  title: "Your citizenship under the British Nationality Act 1981",
  determined: (section: string) => `Based on your answers, your application will record ${section} of the British Nationality Act 1981.`,
  undetermined: "Based on your answers, we could not work out which section of the British Nationality Act 1981 applies to you.",
  continueAnyway: "Your application can still continue.",
  detailsSummary: "How we worked this out",
  detailsIntro: "You told us:",
  months: ["January", "February", "March", "April", "May", "June", "July", "August", "September", "October", "November", "December"],
  basis: {
    naturalisation: () => "You have a certificate of naturalisation or registration.",
    "place-of-birth": (place: string) => `You were born in ${place}.`,
    "date-of-birth": (date: string) => `Your date of birth is ${date}.`,
    "parent-was-british": () => "When you were born, either of your parents was a British citizen or settled.",
    "parent-was-not-british": () => "When you were born, neither of your parents was a British citizen or settled.",
    "is-british-citizen": () => "You are a British citizen.",
    "is-not-british-citizen": () => "You are not a British citizen.",
    "born-in-territory": (place: string) => `You were born in ${place}, which is a British overseas territory.`,
    "born-in-commonwealth": (place: string) => `You were born in ${place}, which is a Commonwealth country.`,
    "no-date-of-birth": () => "We need your date of birth to work out which section applies.",
    "parent-status-unknown": () => "You do not know whether either of your parents was a British citizen or settled when you were born.",
    "british-citizen-unknown": () => "You do not know whether you are a British citizen.",
    "born-elsewhere": (place: string) => `You were born in ${place}, which is not the UK, a British overseas territory or a Commonwealth country.`
  }
};

const cy: typeof en = {
  title: "Eich dinasyddiaeth o dan Ddeddf Cenedligrwydd Prydeinig 1981",
  determined: (section: string) => `Yn seiliedig ar eich atebion, bydd eich cais yn cofnodi ${section} o Ddeddf Cenedligrwydd Prydeinig 1981.`,
  undetermined: "Yn seiliedig ar eich atebion, ni allem weithio allan pa adran o Ddeddf Cenedligrwydd Prydeinig 1981 sy'n berthnasol i chi.",
  continueAnyway: "Gall eich cais barhau o hyd.",
  detailsSummary: "Sut y gwnaethom weithio hyn allan",
  detailsIntro: "Dywedoch wrthym:",
  months: ["Ionawr", "Chwefror", "Mawrth", "Ebrill", "Mai", "Mehefin", "Gorffennaf", "Awst", "Medi", "Hydref", "Tachwedd", "Rhagfyr"],
  basis: {
    naturalisation: () => "Mae gennych dystysgrif brodori neu gofrestru.",
    "place-of-birth": (place: string) => `Cawsoch eich geni yn ${place}.`,
    "date-of-birth": (date: string) => `Eich dyddiad geni yw ${date}.`,
    "parent-was-british": () => "Pan gawsoch eich geni, roedd un o'ch rhieni yn ddinesydd Prydeinig neu wedi ymsefydlu.",
    "parent-was-not-british": () => "Pan gawsoch eich geni, nid oedd un o'ch rhieni yn ddinesydd Prydeinig nac wedi ymsefydlu.",
    "is-british-citizen": () => "Rydych yn ddinesydd Prydeinig.",
    "is-not-british-citizen": () => "Nid ydych yn ddinesydd Prydeinig.",
    "born-in-territory": (place: string) => `Cawsoch eich geni yn ${place}, sy'n diriogaeth dramor Brydeinig.`,
    "born-in-commonwealth": (place: string) => `Cawsoch eich geni yn ${place}, sy'n wlad yn y Gymanwlad.`,
    "no-date-of-birth": () => "Mae angen eich dyddiad geni arnom i weithio allan pa adran sy'n berthnasol.",
    "parent-status-unknown": () => "Nid ydych yn gwybod a oedd un o'ch rhieni yn ddinesydd Prydeinig neu wedi ymsefydlu pan gawsoch eich geni.",
    "british-citizen-unknown": () => "Nid ydych yn gwybod a ydych yn ddinesydd Prydeinig.",
    "born-elsewhere": (place: string) => `Cawsoch eich geni yn ${place}, nad yw'n y DU, yn diriogaeth dramor Brydeinig nac yn wlad yn y Gymanwlad.`
  }
};

// On the minor route the section is the minor's, not the person answering's (spec defect D6), worded as
// `.business_context/MoJ_forms/minor-journey-nationality-redesign.md` §4.1 proposes. "You told us" and "Your application
// can still continue" address the person answering, so they stay. Every sentence is replaced, since every one names its
// subject.
const minorEn = {
  title: "The minor's citizenship under the British Nationality Act 1981",
  determined: (section: string) => `Based on your answers, the application will record ${section} of the British Nationality Act 1981.`,
  undetermined: "Based on your answers, we could not work out which section of the British Nationality Act 1981 applies to the minor.",
  basis: {
    naturalisation: () => "The minor has a certificate of naturalisation or registration.",
    "place-of-birth": (place: string) => `The minor was born in ${place}.`,
    "date-of-birth": (date: string) => `The minor's date of birth is ${date}.`,
    "parent-was-british": () => "When the minor was born, either of their parents was a British citizen or settled.",
    "parent-was-not-british": () => "When the minor was born, neither of their parents was a British citizen or settled.",
    "is-british-citizen": () => "The minor is a British citizen.",
    "is-not-british-citizen": () => "The minor is not a British citizen.",
    "born-in-territory": (place: string) => `The minor was born in ${place}, which is a British overseas territory.`,
    "born-in-commonwealth": (place: string) => `The minor was born in ${place}, which is a Commonwealth country.`,
    "no-date-of-birth": () => "We need the minor's date of birth to work out which section applies.",
    "parent-status-unknown": () => "You do not know whether either of the minor's parents was a British citizen or settled when the minor was born.",
    "british-citizen-unknown": () => "You do not know whether the minor is a British citizen.",
    "born-elsewhere": (place: string) => `The minor was born in ${place}, which is not the UK, a British overseas territory or a Commonwealth country.`
  }
};

// TODO(welsh): English placeholders awaiting translation.
const minorCy: typeof minorEn = {
  title: "The minor's citizenship under the British Nationality Act 1981",
  determined: (section: string) => `Based on your answers, the application will record ${section} of the British Nationality Act 1981.`,
  undetermined: "Based on your answers, we could not work out which section of the British Nationality Act 1981 applies to the minor.",
  basis: {
    naturalisation: () => "The minor has a certificate of naturalisation or registration.",
    "place-of-birth": (place: string) => `The minor was born in ${place}.`,
    "date-of-birth": (date: string) => `The minor's date of birth is ${date}.`,
    "parent-was-british": () => "When the minor was born, either of their parents was a British citizen or settled.",
    "parent-was-not-british": () => "When the minor was born, neither of their parents was a British citizen or settled.",
    "is-british-citizen": () => "The minor is a British citizen.",
    "is-not-british-citizen": () => "The minor is not a British citizen.",
    "born-in-territory": (place: string) => `The minor was born in ${place}, which is a British overseas territory.`,
    "born-in-commonwealth": (place: string) => `The minor was born in ${place}, which is a Commonwealth country.`,
    "no-date-of-birth": () => "We need the minor's date of birth to work out which section applies.",
    "parent-status-unknown": () => "You do not know whether either of the minor's parents was a British citizen or settled when the minor was born.",
    "british-citizen-unknown": () => "You do not know whether the minor is a British citizen.",
    "born-elsewhere": (place: string) => `The minor was born in ${place}, which is not the UK, a British overseas territory or a Commonwealth country.`
  }
};

export const { GET, POST } = createJourneyPage(
  "citizenshipsection",
  { en, cy },
  {
    minorCopy: { en: minorEn, cy: minorCy },
    // The record is part of the draft, which each request reads afresh, so a record set while the page was SHOWN would be
    // gone by the time Continue is posted. Recording it here, before the page's save, is what puts it in the draft.
    post: async ({ req }) => {
      const state = getJourney(req.session);
      const derived = deriveCitizenshipSection(state.answers);
      state.citizenship = { section: derived.section, provenance: derived.provenance };
      return false;
    },
    view: ({ state, copy }) => {
      const derived = deriveCitizenshipSection(state.answers);

      // Recording provenance on the page that SHOWS the section is deliberate rather than incidental:
      // NAT-5 requires the record to say how the section was arrived at, and the only moment at which
      // that is true of a derived answer is the moment the applicant is shown it and continues. The
      // session is persisted with the response.
      state.citizenship = { section: derived.section, provenance: derived.provenance };

      return {
        section: derived.section,
        summary: derived.section ? copy.determined(derived.section) : copy.undetermined,
        isUndetermined: derived.section === null,
        basis: derived.basis.map((reason) => copy.basis[reason.code](subject(reason, copy.months))),
        // The static strings the template reads. Passed explicitly rather than by spreading `copy`,
        // which would put the `determined` and `basis` FUNCTIONS into the view model — Nunjucks
        // renders a function as "function () { … }" without complaining.
        continueAnyway: copy.continueAnyway,
        detailsSummary: copy.detailsSummary,
        detailsIntro: copy.detailsIntro
      };
    }
  }
);

/**
 * What the sentence for a reason code quotes back — a place, or a date in the applicant's language.
 *
 * The date is assembled from the copy's month names rather than `toLocaleDateString`, so a Welsh
 * applicant reads a Welsh month without the server needing an ICU locale installed.
 */
function subject(reason: DerivationReason, months: string[]): string {
  if ("date" in reason) return `${reason.date.getDate()} ${months[reason.date.getMonth()]} ${reason.date.getFullYear()}`;
  if ("place" in reason) return reason.place ?? "";
  return "";
}
