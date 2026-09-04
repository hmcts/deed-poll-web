import { createJourneyPage } from "../../journey/journey-page.js";

// Not a captured page. The adult journey never asks the applicant's date of birth, yet every limb of
// the section derivation turns on it — see `libs/deed-poll-journey/src/journey/citizenship-derivation.ts`.
//
// The hint follows the GOV.UK dates pattern: an example date, not a format string. "DD MM YYYY" tells
// someone who already knows the format nothing, and someone who does not even less.
const en = {
  title: "What is your date of birth?",
  fields: {
    dateofbirth_date_1: {
      legend: "What is your date of birth?",
      legendIsPageHeading: true,
      hint: "For example, 27 3 1982",
      errorMessage: "Enter your date of birth",
      partLabels: { day: "Day", month: "Month", year: "Year" }
    }
  }
};

const cy = {
  title: "Beth yw eich dyddiad geni?",
  fields: {
    dateofbirth_date_1: {
      legend: "Beth yw eich dyddiad geni?",
      legendIsPageHeading: true,
      hint: "Er enghraifft, 27 3 1982",
      errorMessage: "Nodwch eich dyddiad geni",
      partLabels: { day: "Diwrnod", month: "Mis", year: "Blwyddyn" }
    }
  }
};

export const { GET, POST } = createJourneyPage("dateofbirth", { en, cy });
