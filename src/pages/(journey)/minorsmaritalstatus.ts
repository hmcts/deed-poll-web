import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §5.1 and the captured
// `minor-journey/Step_5_minors-marital-status.html`. The error message is new: the capture records none.
const en = {
  title: "Minor's marital status",
  fields: {
    minorsmaritalstatus_radios_1: {
      legend: "Minor's marital status",
      legendIsPageHeading: true,
      hint: "Is the minor currently married or in a civil partnership, or have they ever been married or in a civil partnership?",
      errorMessage: "Select whether the minor is or has been married or in a civil partnership",
      options: {
        Yes: { text: "Yes", hint: "You will be directed to complete an adult application" },
        No: { text: "No" }
      }
    }
  }
};

const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Minor's marital status",
  fields: {
    minorsmaritalstatus_radios_1: {
      // TODO(welsh): English placeholder until translated.
      legend: "Minor's marital status",
      legendIsPageHeading: true,
      // TODO(welsh): English placeholder until translated.
      hint: "Is the minor currently married or in a civil partnership, or have they ever been married or in a civil partnership?",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Select whether the minor is or has been married or in a civil partnership",
      options: {
        // TODO(welsh): English placeholder for the hint until translated.
        Yes: { text: "Oes", hint: "You will be directed to complete an adult application" },
        No: { text: "Nac oes" }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("minorsmaritalstatus", { en, cy });
