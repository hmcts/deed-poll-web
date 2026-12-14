import { createJourneyPage } from "../../journey/journey-page.js";

// Not a captured page — the first of the factual questions that replace the `/ajnationalityact`
// section picker (NAT-1). Copy is drafted from the NestJS prototype's `src/journey/citizenship-questions.pages.ts`.
const en = {
  title: "Do you have a certificate of naturalisation or registration?",
  fields: {
    naturalisation_radios_1: {
      legend: "Do you have a certificate of naturalisation or registration?",
      legendIsPageHeading: true,
      hint: "This is a document issued by the Home Office confirming you became a British citizen. You will need to upload a copy of it later in this application.",
      errorMessage: "Select whether you have a certificate of naturalisation or registration",
      options: {
        Yes: { text: "Yes" },
        No: { text: "No" },
        "I don't know": { text: "I don't know" }
      }
    }
  }
};

const cy = {
  title: "A oes gennych dystysgrif brodori neu gofrestru?",
  fields: {
    naturalisation_radios_1: {
      legend: "A oes gennych dystysgrif brodori neu gofrestru?",
      legendIsPageHeading: true,
      hint: "Dogfen a gyhoeddir gan y Swyddfa Gartref yw hon, sy'n cadarnhau eich bod wedi dod yn ddinesydd Prydeinig. Bydd angen i chi uwchlwytho copi ohoni yn nes ymlaen yn y cais hwn.",
      errorMessage: "Dewiswch a oes gennych dystysgrif brodori neu gofrestru",
      options: {
        Yes: { text: "Oes" },
        No: { text: "Nac oes" },
        "I don't know": { text: "Nid wyf yn gwybod" }
      }
    }
  }
};

// On the minor route the question is about the minor, not the person answering (spec defect D6), worded as
// `.business_context/MoJ_forms/minor-journey-nationality-redesign.md` §4.1 proposes. Laid over the copy above when the
// journey type is Minor; option values are untouched.
const minorEn = {
  title: "Does the minor have a certificate of naturalisation or registration?",
  fields: {
    naturalisation_radios_1: {
      legend: "Does the minor have a certificate of naturalisation or registration?",
      hint: "This is a document issued by the Home Office confirming the minor became a British citizen. You will need to upload a copy of it later in this application.",
      errorMessage: "Select whether the minor has a certificate of naturalisation or registration"
    }
  }
};

// TODO(welsh): English placeholders awaiting translation.
const minorCy = {
  title: "Does the minor have a certificate of naturalisation or registration?",
  fields: {
    naturalisation_radios_1: {
      legend: "Does the minor have a certificate of naturalisation or registration?",
      hint: "This is a document issued by the Home Office confirming the minor became a British citizen. You will need to upload a copy of it later in this application.",
      errorMessage: "Select whether the minor has a certificate of naturalisation or registration"
    }
  }
};

export const { GET, POST } = createJourneyPage("naturalisation", { en, cy }, { minorCopy: { en: minorEn, cy: minorCy } });
