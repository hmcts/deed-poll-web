import { createJourneyPage } from "../../journey/journey-page.js";

// A first version of the copy for the business to review (`docs/plans/20261218-citizen-court-consideration.md`,
// decision 4). The option keys are the api's codes and never change; only their text does.
const en = {
  title: "Is there anything you want the court to consider?",
  fields: {
    courtconsideration_checkboxes_1: {
      legend: "Is there anything you want the court to consider?",
      legendIsPageHeading: true,
      hint: "Select all that apply.",
      divider: "or",
      errorMessage: "Select if there is anything you want the court to consider, or select 'No, there is nothing else'",
      errors: { exclusive: "Select 'No, there is nothing else' on its own, or untick it" },
      options: {
        NonPublication: { text: "The applicant does not want their change of name published in The Gazette" },
        DomesticAbuse: { text: "There are domestic abuse concerns" },
        SeparatedOrEstranged: { text: "The applicant is separated or estranged from their family" },
        DeclarantRequirementsNotMet: { text: "The applicant has not known anyone for 10 years who can make the statutory declaration" },
        Other: { text: "Something else" },
        None: { text: "No, there is nothing else" }
      }
    },
    courtconsideration_textarea_1: {
      label: "Tell us more",
      hint: "Explain what you want the court to consider and why. You can upload evidence on the next page.",
      errorMessage: "Tell us what you want the court to consider",
      errors: { tooLong: "Tell us more must be 1,000 characters or fewer" }
    }
  }
};

// TODO(welsh): English placeholders awaiting translation.
const cy = {
  title: "Is there anything you want the court to consider?",
  fields: {
    courtconsideration_checkboxes_1: {
      legend: "Is there anything you want the court to consider?",
      legendIsPageHeading: true,
      hint: "Select all that apply.",
      divider: "or",
      errorMessage: "Select if there is anything you want the court to consider, or select 'No, there is nothing else'",
      errors: { exclusive: "Select 'No, there is nothing else' on its own, or untick it" },
      options: {
        NonPublication: { text: "The applicant does not want their change of name published in The Gazette" },
        DomesticAbuse: { text: "There are domestic abuse concerns" },
        SeparatedOrEstranged: { text: "The applicant is separated or estranged from their family" },
        DeclarantRequirementsNotMet: { text: "The applicant has not known anyone for 10 years who can make the statutory declaration" },
        Other: { text: "Something else" },
        None: { text: "No, there is nothing else" }
      }
    },
    courtconsideration_textarea_1: {
      label: "Tell us more",
      hint: "Explain what you want the court to consider and why. You can upload evidence on the next page.",
      errorMessage: "Tell us what you want the court to consider",
      errors: { tooLong: "Tell us more must be 1,000 characters or fewer" }
    }
  }
};

// On the minor route the person answering is the parent, and the subject is the minor.
const minorEn = {
  fields: {
    courtconsideration_checkboxes_1: {
      options: {
        NonPublication: { text: "I do not want the minor's change of name published in The Gazette" },
        SeparatedOrEstranged: { text: "The minor's parents are separated or estranged" },
        DeclarantRequirementsNotMet: { text: "I have not known anyone for 10 years who can make the statutory declaration" }
      }
    }
  }
};

// TODO(welsh): English placeholders awaiting translation.
const minorCy = {
  fields: {
    courtconsideration_checkboxes_1: {
      options: {
        NonPublication: { text: "I do not want the minor's change of name published in The Gazette" },
        SeparatedOrEstranged: { text: "The minor's parents are separated or estranged" },
        DeclarantRequirementsNotMet: { text: "I have not known anyone for 10 years who can make the statutory declaration" }
      }
    }
  }
};

export const { GET, POST } = createJourneyPage("courtconsideration", { en, cy }, { minorCopy: { en: minorEn, cy: minorCy } });
