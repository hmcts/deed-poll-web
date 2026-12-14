import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §4.4 and the captured
// `adult-journey/change_name_legal_rep/Step_3_your-details.html`, which carries the intro line the spec
// table omits. One heading for both branches, as captured: the page asks no relationship question.
//
// The email hint is what tells this address apart from `/submittersemailaddress`'s (D10), so it is kept
// exactly as captured.
const en = {
  title: "Your details",
  intro: "Enter your details as the legal representative or person completing this form on behalf of someone else who is changing their name",
  fields: {
    legalrepresentative_text_1: {
      label: "Full name",
      errorMessage: "Enter your full name",
      errors: { tooLong: "Full name must be 100 characters or fewer" }
    },
    legalrepresentative_email_1: {
      label: "Email address",
      hint: "We will use this email address to contact you if there are any queries with the application",
      errorMessage: "Enter your email address",
      errors: {
        format: "Enter an email address in the correct format, like name@example.com",
        tooLong: "Email address must be 256 characters or fewer"
      }
    },
    legalrepresentative_address_1: {
      legend: "Address",
      errorMessage: "Enter your address",
      errors: {
        address: {
          missingParts: (parts: string) => `Enter ${parts}`,
          partTooLong: (part: string, max: number) => `${part.charAt(0).toUpperCase()}${part.slice(1)} must be ${max} characters or fewer`,
          postcode: "Enter a full UK postcode"
        }
      },
      partLabels: {
        address_line_one: "Address line 1",
        address_line_two: "Address line 2 (optional)",
        city: "Town or city",
        county: "County (optional)",
        postcode: "Postcode",
        country: "Country"
      }
    }
  }
};

// The strings shared with `/submittersemailaddress` and `/applicantsaddress` carry their Welsh. The rest
// are English placeholders.
const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Your details",
  // TODO(welsh): English placeholder until translated.
  intro: "Enter your details as the legal representative or person completing this form on behalf of someone else who is changing their name",
  fields: {
    legalrepresentative_text_1: {
      // TODO(welsh): English placeholder until translated.
      label: "Full name",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter your full name",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Full name must be 100 characters or fewer" }
    },
    legalrepresentative_email_1: {
      label: "Cyfeiriad e-bost",
      // TODO(welsh): English placeholder until translated.
      hint: "We will use this email address to contact you if there are any queries with the application",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter your email address",
      errors: {
        format: "Nodwch gyfeiriad e-bost yn y fformat cywir, fel enw@enghraifft.com",
        tooLong: "Rhaid i'r cyfeiriad e-bost fod yn 256 nod neu lai"
      }
    },
    legalrepresentative_address_1: {
      // TODO(welsh): English placeholder until translated.
      legend: "Address",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter your address",
      errors: {
        address: {
          missingParts: (parts: string) => `Nodwch ${parts}`,
          partTooLong: (part: string, max: number) => `Rhaid i ${part} fod yn ${max} nod neu lai`,
          postcode: "Nodwch god post llawn y DU"
        }
      },
      partLabels: {
        address_line_one: "Cyfeiriad llinell 1",
        address_line_two: "Cyfeiriad llinell 2 (dewisol)",
        city: "Tref neu ddinas",
        county: "Sir (dewisol)",
        postcode: "Cod post",
        country: "Gwlad"
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("legalrepresentative", { en, cy }, { view: ({ copy }) => ({ intro: copy.intro }) });
