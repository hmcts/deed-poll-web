import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §5.1 and the captured
// `minor-journey/Step_2_name-of-person-with-parental-responsibility.html`. The person named here is the
// submitter, so the page speaks to them as "you".
const en = {
  title: "Name of person with parental responsibility",
  intro: "Enter the name of the person submitting the application.",
  fields: {
    parentsdetails_text_5: {
      label: "Forenames",
      errorMessage: "Enter your forenames",
      errors: { tooLong: "Forenames must be 100 characters or fewer" }
    },
    parentsdetails_text_6: {
      label: "Middle names (optional)",
      hint: "You must state any middle name or names you have or leave blank if you do not have a middle name",
      errors: { tooLong: "Middle names must be 100 characters or fewer" }
    },
    parentsdetails_text_4: {
      label: "Surname",
      errorMessage: "Enter your surname",
      errors: { tooLong: "Surname must be 100 characters or fewer" }
    },
    parentsdetails_text_2: {
      label: "What is your relationship to the minor?",
      hint: "Specify if you are the minor's mother, father, guardian, or state your legal responsibility",
      errorMessage: "Enter your relationship to the minor",
      errors: { tooLong: "Your relationship to the minor must be 100 characters or fewer" }
    },
    parentsdetails_address_1: {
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
    },
    parentsdetails_radios_1: {
      legend: "Is there more than one person with parental responsibility?",
      errorMessage: "Select whether there is more than one person with parental responsibility",
      options: {
        Yes: { text: "Yes" },
        No: { text: "No" }
      }
    }
  }
};

// The address parts and their errors carry `/legalrepresentative`'s Welsh, and Yes/No `/naturalisation`'s.
// The rest are English placeholders.
const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Name of person with parental responsibility",
  // TODO(welsh): English placeholder until translated.
  intro: "Enter the name of the person submitting the application.",
  fields: {
    parentsdetails_text_5: {
      // TODO(welsh): English placeholder until translated.
      label: "Forenames",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter your forenames",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Forenames must be 100 characters or fewer" }
    },
    parentsdetails_text_6: {
      // TODO(welsh): English placeholder until translated.
      label: "Middle names (optional)",
      // TODO(welsh): English placeholder until translated.
      hint: "You must state any middle name or names you have or leave blank if you do not have a middle name",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Middle names must be 100 characters or fewer" }
    },
    parentsdetails_text_4: {
      // TODO(welsh): English placeholder until translated.
      label: "Surname",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter your surname",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Surname must be 100 characters or fewer" }
    },
    parentsdetails_text_2: {
      // TODO(welsh): English placeholder until translated.
      label: "What is your relationship to the minor?",
      // TODO(welsh): English placeholder until translated.
      hint: "Specify if you are the minor's mother, father, guardian, or state your legal responsibility",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter your relationship to the minor",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Your relationship to the minor must be 100 characters or fewer" }
    },
    parentsdetails_address_1: {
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
    },
    parentsdetails_radios_1: {
      // TODO(welsh): English placeholder until translated.
      legend: "Is there more than one person with parental responsibility?",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Select whether there is more than one person with parental responsibility",
      options: {
        Yes: { text: "Oes" },
        No: { text: "Nac oes" }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("parentsdetails", { en, cy }, { view: ({ copy }) => ({ intro: copy.intro }) });
