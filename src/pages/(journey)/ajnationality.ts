import { clearEligibility, eligibilityNationality, NATIONALITY_FIELD } from "../../eligibility/eligibility.js";
import { createJourneyPage } from "../../journey/journey-page.js";

// Copy for the three citizenship categories is transcribed verbatim from
// `.business_context/MoJ_forms/journey-map.md` §6.
//
// The fourth option is not in the captured page: it is the fix for spec defect D5, which the captured
// service leaves an applicant in none of the three categories stuck on. The option text is ours, so it
// says what happens next rather than only what the applicant is not — someone who has just been told
// none of the categories fit them should not have to guess whether that ends the application.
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
        "Commonwealth citizen": { text: "Commonwealth citizen" },
        "None of these": { text: "None of these" }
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
        "Commonwealth citizen": { text: "Dinesydd y Gymanwlad" },
        // Machine-drafted, like the rest of this repo's `cy`. Welsh review is tracked separately.
        "None of these": { text: "Dim un o'r rhain" }
      }
    }
  }
};

// The answer to the eligibility check before sign-in, suggested so nobody is asked twice (plan decision 3).
export const { GET, POST } = createJourneyPage(
  "ajnationality",
  { en, cy },
  {
    prefill: (req) => {
      const nationality = eligibilityNationality(req.session);
      return nationality ? { [NATIONALITY_FIELD]: nationality } : undefined;
    },
    // Suggested once: after the citizen has posted this page their own answer is what it shows.
    post: ({ req }) => {
      clearEligibility(req.session);
      return false;
    }
  }
);
