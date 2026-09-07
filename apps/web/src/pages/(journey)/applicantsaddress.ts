import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §4.4. The captured hint holds
// a literal `&nbsp;` after the first sentence, rendering as a double space; it is a single space here
// (the D4 class of defect, fixed while transcribing rather than reproduced).
const en = {
  title: "Applicant's address",
  fields: {
    applicantsaddress_address_1: {
      legend: "Applicant's address",
      legendIsPageHeading: true,
      hint: "This must be the applicant's permanent address. This address will be used to send your documents to.",
      errorMessage: "Enter the applicant's address",
      // Functions rather than strings because the missing parts and the offending part are only known
      // per submission, and Welsh does not put the list where English does.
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

const cy = {
  title: "Cyfeiriad y ceisydd",
  fields: {
    applicantsaddress_address_1: {
      legend: "Cyfeiriad y ceisydd",
      legendIsPageHeading: true,
      hint: "Rhaid i hwn fod yn gyfeiriad parhaol y ceisydd. Bydd y cyfeiriad hwn yn cael ei ddefnyddio i anfon eich dogfennau atoch.",
      errorMessage: "Nodwch gyfeiriad y ceisydd",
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

export const { GET, POST } = createJourneyPage("applicantsaddress", { en, cy });
