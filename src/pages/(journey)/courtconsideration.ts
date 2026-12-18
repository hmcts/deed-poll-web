import { COURT_CONSIDERATION_OPTIONS, MINOR_COURT_CONSIDERATION_OPTIONS, optionCopy } from "../../journey/court-consideration-options.js";
import { createJourneyPage } from "../../journey/journey-page.js";

// A first version of the copy for the business to review (`docs/plans/completed/20261218-citizen-court-consideration.md`,
// decision 4). The options' text is shared with `/check-answers`; the keys are the api's codes and never change.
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
      options: optionCopy(COURT_CONSIDERATION_OPTIONS.en)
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
      options: optionCopy(COURT_CONSIDERATION_OPTIONS.cy)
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
      options: optionCopy(MINOR_COURT_CONSIDERATION_OPTIONS.en)
    }
  }
};

// TODO(welsh): English placeholders awaiting translation.
const minorCy = {
  fields: {
    courtconsideration_checkboxes_1: {
      options: optionCopy(MINOR_COURT_CONSIDERATION_OPTIONS.cy)
    }
  }
};

export const { GET, POST } = createJourneyPage("courtconsideration", { en, cy }, { minorCopy: { en: minorEn, cy: minorCy } });
