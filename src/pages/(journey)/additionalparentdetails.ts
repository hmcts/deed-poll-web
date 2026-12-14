import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed from `.business_context/MoJ_forms/journey-map.md` §5.1 and the captured
// `minor-journey/Step_2a_additional-parent-or-guardian.html`, with the double space after "Additional"
// removed from the labels (D4).
const en = {
  title: "Additional parent or guardian",
  fields: {
    additionalparentdetails_text_1: {
      label: "Additional parent or guardian's forenames",
      errorMessage: "Enter the additional parent or guardian's forenames",
      errors: { tooLong: "Additional parent or guardian's forenames must be 100 characters or fewer" }
    },
    additionalparentdetails_text_2: {
      label: "Additional parent or guardian's middle names (optional)",
      hint: "You must state any middle name or names they have or leave blank if they do not have a middle name",
      errors: { tooLong: "Additional parent or guardian's middle names must be 100 characters or fewer" }
    },
    additionalparentdetails_text_3: {
      label: "Additional parent or guardian's surname",
      errorMessage: "Enter the additional parent or guardian's surname",
      errors: { tooLong: "Additional parent or guardian's surname must be 100 characters or fewer" }
    },
    additionalparentdetails_text_4: {
      label: "What is their relationship to the minor?",
      hint: "Are they the minor's mother, father or guardian",
      errorMessage: "Enter their relationship to the minor",
      errors: { tooLong: "Their relationship to the minor must be 100 characters or fewer" }
    }
  }
};

const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Additional parent or guardian",
  fields: {
    additionalparentdetails_text_1: {
      // TODO(welsh): English placeholder until translated.
      label: "Additional parent or guardian's forenames",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter the additional parent or guardian's forenames",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Additional parent or guardian's forenames must be 100 characters or fewer" }
    },
    additionalparentdetails_text_2: {
      // TODO(welsh): English placeholder until translated.
      label: "Additional parent or guardian's middle names (optional)",
      // TODO(welsh): English placeholder until translated.
      hint: "You must state any middle name or names they have or leave blank if they do not have a middle name",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Additional parent or guardian's middle names must be 100 characters or fewer" }
    },
    additionalparentdetails_text_3: {
      // TODO(welsh): English placeholder until translated.
      label: "Additional parent or guardian's surname",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter the additional parent or guardian's surname",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Additional parent or guardian's surname must be 100 characters or fewer" }
    },
    additionalparentdetails_text_4: {
      // TODO(welsh): English placeholder until translated.
      label: "What is their relationship to the minor?",
      // TODO(welsh): English placeholder until translated.
      hint: "Are they the minor's mother, father or guardian",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter their relationship to the minor",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Their relationship to the minor must be 100 characters or fewer" }
    }
  }
};

export const { GET, POST } = createJourneyPage("additionalparentdetails", { en, cy });
