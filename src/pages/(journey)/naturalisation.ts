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

export const { GET, POST } = createJourneyPage("naturalisation", { en, cy });
