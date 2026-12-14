import { createJourneyPage } from "../../journey/journey-page.js";

// Copy from `.business_context/MoJ_forms/journey-map.md` §5.1 and the captured `minor-journey/Step_6_minors_dob.html`.
// The page asks the date only (plan `docs/plans/20261214-citizen-minor-journey.md`, decision 2), and its title is the
// h1's words, not the captured "Minor's  age" (D2). The per-problem sentences follow `/dateofbirth`'s.
const en = {
  title: "Minor's date of birth",
  fields: {
    minorsdateofbirthandstatus_date_1: {
      legend: "Minor's date of birth",
      legendIsPageHeading: true,
      hint: "For example, 27 3 2015",
      errorMessage: "Enter the minor's date of birth",
      errors: {
        date: {
          day: "Minor's date of birth must include a real day",
          month: "Minor's date of birth must include a real month",
          year: "Minor's date of birth must include a real year",
          invalid: "Minor's date of birth must be a real date",
          future: "Minor's date of birth must be in the past",
          tooOld: "The minor must be 17 or under. If they are 18 or over, go back and choose Adult"
        }
      },
      partLabels: { day: "Day", month: "Month", year: "Year" }
    }
  }
};

const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Minor's date of birth",
  fields: {
    minorsdateofbirthandstatus_date_1: {
      // TODO(welsh): English placeholder until translated.
      legend: "Minor's date of birth",
      legendIsPageHeading: true,
      // TODO(welsh): English placeholder until translated.
      hint: "For example, 27 3 2015",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter the minor's date of birth",
      errors: {
        // TODO(welsh): English placeholders until translated.
        date: {
          day: "Minor's date of birth must include a real day",
          month: "Minor's date of birth must include a real month",
          year: "Minor's date of birth must include a real year",
          invalid: "Minor's date of birth must be a real date",
          future: "Minor's date of birth must be in the past",
          tooOld: "The minor must be 17 or under. If they are 18 or over, go back and choose Adult"
        }
      },
      partLabels: { day: "Diwrnod", month: "Mis", year: "Blwyddyn" }
    }
  }
};

export const { GET, POST } = createJourneyPage("minorsdateofbirthandstatus", { en, cy });
