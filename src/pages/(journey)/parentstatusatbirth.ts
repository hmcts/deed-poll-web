import { createJourneyPage } from "../../journey/journey-page.js";

// Not a captured page. Reached only by an applicant the date and place of birth already make a
// section 1(1) candidate, so it is never asked of someone it cannot help.
//
// Framed around the applicant's own birth, which is what the adult path is about. The minor path asks
// the same question framed around the minor's birth — a question the answering parent can actually
// remember (MIN-8) — through the minor copy below.
const en = {
  title: "When you were born, was either of your parents a British citizen, or settled in the UK or in the country where you were born?",
  fields: {
    parentstatusatbirth_radios_1: {
      legend: "When you were born, was either of your parents a British citizen, or settled in the UK or in the country where you were born?",
      legendIsPageHeading: true,
      hint: "Settled means they had permission to live in the country permanently. If you are not sure, choose 'I don't know' — your application can still continue.",
      errorMessage: "Select whether either of your parents was a British citizen or settled",
      options: {
        Yes: { text: "Yes" },
        No: { text: "No" },
        "I don't know": { text: "I don't know" }
      }
    }
  }
};

const cy = {
  title: "Pan gawsoch eich geni, a oedd un o'ch rhieni yn ddinesydd Prydeinig, neu wedi ymsefydlu yn y DU neu yn y wlad y cawsoch eich geni ynddi?",
  fields: {
    parentstatusatbirth_radios_1: {
      legend: "Pan gawsoch eich geni, a oedd un o'ch rhieni yn ddinesydd Prydeinig, neu wedi ymsefydlu yn y DU neu yn y wlad y cawsoch eich geni ynddi?",
      legendIsPageHeading: true,
      hint: "Mae ymsefydlu yn golygu bod ganddynt ganiatâd i fyw yn y wlad yn barhaol. Os nad ydych yn siŵr, dewiswch 'Nid wyf yn gwybod' — gall eich cais barhau o hyd.",
      errorMessage: "Dewiswch a oedd un o'ch rhieni yn ddinesydd Prydeinig neu wedi ymsefydlu",
      options: {
        Yes: { text: "Oedd" },
        No: { text: "Nac oedd" },
        "I don't know": { text: "Nid wyf yn gwybod" }
      }
    }
  }
};

// On the minor route the question is about the minor, not the person answering (spec defect D6), worded as
// `.business_context/MoJ_forms/minor-journey-nationality-redesign.md` §4.1 proposes. Laid over the copy above when the
// journey type is Minor; option values are untouched.
// The hint names no one's birth, so it stays as it is.
const minorEn = {
  title: "When the minor was born, was either of their parents a British citizen, or settled in the UK or in the country where the minor was born?",
  fields: {
    parentstatusatbirth_radios_1: {
      legend: "When the minor was born, was either of their parents a British citizen, or settled in the UK or in the country where the minor was born?",
      errorMessage: "Select whether either of the minor's parents was a British citizen or settled"
    }
  }
};

// TODO(welsh): English placeholders awaiting translation.
const minorCy = {
  title: "When the minor was born, was either of their parents a British citizen, or settled in the UK or in the country where the minor was born?",
  fields: {
    parentstatusatbirth_radios_1: {
      legend: "When the minor was born, was either of their parents a British citizen, or settled in the UK or in the country where the minor was born?",
      errorMessage: "Select whether either of the minor's parents was a British citizen or settled"
    }
  }
};

export const { GET, POST } = createJourneyPage("parentstatusatbirth", { en, cy }, { minorCopy: { en: minorEn, cy: minorCy } });
