import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §4.4. The option keys
// are the submitted values, which in this service are also the captured labels.
const en = {
  title: "Applicant's legal marital status",
  fields: {
    ajcurrentstatus_radios_1: {
      legend: "Applicant's legal marital status",
      legendIsPageHeading: true,
      hint: "Select the applicant's current legal marital status",
      errorMessage: "Select the applicant's legal marital status",
      options: {
        "Single, never married and never registered in a civil partnership": {
          text: "Single, never married and never registered in a civil partnership"
        },
        "Married/civil partnership": { text: "Married/civil partnership" },
        Widowed: { text: "Widowed" },
        "Divorced/civil partnership dissolved": { text: "Divorced/civil partnership dissolved" }
      }
    }
  }
};

const cy = {
  title: "Statws priodasol cyfreithiol y ceisydd",
  fields: {
    ajcurrentstatus_radios_1: {
      legend: "Statws priodasol cyfreithiol y ceisydd",
      legendIsPageHeading: true,
      hint: "Dewiswch statws priodasol cyfreithiol cyfredol y ceisydd",
      errorMessage: "Dewiswch statws priodasol cyfreithiol y ceisydd",
      options: {
        "Single, never married and never registered in a civil partnership": {
          text: "Sengl, heb briodi erioed a heb gofrestru partneriaeth sifil erioed"
        },
        "Married/civil partnership": { text: "Priod/partneriaeth sifil" },
        Widowed: { text: "Gweddw" },
        "Divorced/civil partnership dissolved": { text: "Wedi ysgaru/partneriaeth sifil wedi'i diddymu" }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("ajcurrentstatus", { en, cy });
