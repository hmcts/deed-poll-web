import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §5.1 and the captured
// `minor-journey/Step_3_minors-new-name.html`.
const en = {
  title: "Minor's new name in full",
  fields: {
    minorsnewname_text_1: {
      label: "Minor's new forenames",
      hint: "Titles such as Mr, Mrs, Lady or Sir will not be accepted",
      errorMessage: "Enter the minor's new forenames",
      errors: { tooLong: "Minor's new forenames must be 100 characters or fewer" }
    },
    minorsnewname_text_2: {
      label: "Minor's new middle names (optional)",
      hint: "If applicable, state any middle name or names in full or leave blank if the minor does not want a middle name.",
      errors: { tooLong: "Minor's new middle names must be 100 characters or fewer" }
    },
    minorsnewname_text_3: {
      label: "Minor's new surname",
      errorMessage: "Enter the minor's new surname",
      errors: { tooLong: "Minor's new surname must be 100 characters or fewer" }
    }
  }
};

// The titles hint carries `/ajnewname`'s Welsh. The rest are English placeholders.
const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Minor's new name in full",
  fields: {
    minorsnewname_text_1: {
      // TODO(welsh): English placeholder until translated.
      label: "Minor's new forenames",
      hint: "Ni fydd teitlau fel Mr, Mrs, Lady neu Sir yn cael eu derbyn",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter the minor's new forenames",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Minor's new forenames must be 100 characters or fewer" }
    },
    minorsnewname_text_2: {
      // TODO(welsh): English placeholder until translated.
      label: "Minor's new middle names (optional)",
      // TODO(welsh): English placeholder until translated.
      hint: "If applicable, state any middle name or names in full or leave blank if the minor does not want a middle name.",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Minor's new middle names must be 100 characters or fewer" }
    },
    minorsnewname_text_3: {
      // TODO(welsh): English placeholder until translated.
      label: "Minor's new surname",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter the minor's new surname",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Minor's new surname must be 100 characters or fewer" }
    }
  }
};

export const { GET, POST } = createJourneyPage("minorsnewname", { en, cy });
