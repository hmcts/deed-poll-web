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
      // Whole sentences per problem, because the message cannot be assembled from the legend: the
      // legend is the question ("What is your date of birth?"), and appending a clause to a question
      // reads as one. GOV.UK's dates pattern names the thing, not the question.
      errors: {
        date: {
          day: "Date of birth must include a real day",
          month: "Date of birth must include a real month",
          year: "Date of birth must include a real year",
          invalid: "Date of birth must be a real date",
          future: "Date of birth must be in the past"
        }
      },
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
      errors: {
        date: {
          day: "Rhaid i'r dyddiad geni gynnwys diwrnod dilys",
          month: "Rhaid i'r dyddiad geni gynnwys mis dilys",
          year: "Rhaid i'r dyddiad geni gynnwys blwyddyn ddilys",
          invalid: "Rhaid i'r dyddiad geni fod yn ddyddiad dilys",
          future: "Rhaid i'r dyddiad geni fod yn y gorffennol"
        }
      },
      partLabels: { day: "Diwrnod", month: "Mis", year: "Blwyddyn" }
    }
  }
};

export const { GET, POST } = createJourneyPage("dateofbirth", { en, cy });
