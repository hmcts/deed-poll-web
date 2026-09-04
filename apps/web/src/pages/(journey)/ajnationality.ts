import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §6. The captured page
// offers no hints on the options and no "none of these" escape route — spec defect D5, left as the
// spec records it here and fixed in plan 03. The derived questions that follow do give an applicant
// born outside every recognised category an explicit outcome.
const en = {
  title: "Applicant's nationality",
  fields: {
    ajnationality_radios_1: {
      legend: "Applicant's nationality",
      legendIsPageHeading: true,
      errorMessage: "Select the applicant's nationality",
      options: {
        "British citizen": { text: "British citizen" },
        "British dependent territories citizen": { text: "British dependent territories citizen" },
        "Commonwealth citizen": { text: "Commonwealth citizen" }
      }
    }
  }
};

const cy = {
  title: "Cenedligrwydd y ceisydd",
  fields: {
    ajnationality_radios_1: {
      legend: "Cenedligrwydd y ceisydd",
      legendIsPageHeading: true,
      errorMessage: "Dewiswch genedligrwydd y ceisydd",
      options: {
        "British citizen": { text: "Dinesydd Prydeinig" },
        "British dependent territories citizen": { text: "Dinesydd tiriogaethau dibynnol Prydain" },
        "Commonwealth citizen": { text: "Dinesydd y Gymanwlad" }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("ajnationality", { en, cy });
