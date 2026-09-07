import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §6.
//
// The hint is what distinguishes this email from the representative's on the branches that collect
// both (spec defect D10), so it is kept exactly as captured. The summary's row labels do the rest.
const en = {
  title: "Email address",
  fields: {
    submittersemailaddress_email_1: {
      label: "Email address",
      legendIsPageHeading: true,
      hint: "Enter the email address you would like all correspondence regarding this application sent to.",
      errorMessage: "Enter the email address correspondence should be sent to",
      errors: {
        format: "Enter an email address in the correct format, like name@example.com",
        tooLong: "Email address must be 256 characters or fewer"
      }
    }
  }
};

const cy: typeof en = {
  title: "Cyfeiriad e-bost",
  fields: {
    submittersemailaddress_email_1: {
      label: "Cyfeiriad e-bost",
      legendIsPageHeading: true,
      hint: "Nodwch y cyfeiriad e-bost yr hoffech i'r holl ohebiaeth ynghylch y cais hwn gael ei anfon ato.",
      errorMessage: "Nodwch y cyfeiriad e-bost y dylid anfon gohebiaeth ato",
      errors: {
        format: "Nodwch gyfeiriad e-bost yn y fformat cywir, fel enw@enghraifft.com",
        tooLong: "Rhaid i'r cyfeiriad e-bost fod yn 256 nod neu lai"
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("submittersemailaddress", { en, cy });
