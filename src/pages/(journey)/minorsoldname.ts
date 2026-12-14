import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §5.1 and the captured
// `minor-journey/Step_4_minors-old-name.html`.
const en = {
  title: "Minor's old name in full",
  fields: {
    minorsoldname_text_1: {
      label: "Minor's old forenames",
      errorMessage: "Enter the minor's old forenames",
      errors: { tooLong: "Minor's old forenames must be 100 characters or fewer" }
    },
    minorsoldname_text_2: {
      label: "Minor's old middle names (optional)",
      hint: "You must state any middle names shown on the minor's birth certificate or leave blank if the minor does not have a middle name.",
      errors: { tooLong: "Minor's old middle names must be 100 characters or fewer" }
    },
    minorsoldname_text_3: {
      label: "Minor's old surname",
      errorMessage: "Enter the minor's old surname",
      errors: { tooLong: "Minor's old surname must be 100 characters or fewer" }
    }
  }
};

const cy: typeof en = {
  // TODO(welsh): English placeholder until translated.
  title: "Minor's old name in full",
  fields: {
    minorsoldname_text_1: {
      // TODO(welsh): English placeholder until translated.
      label: "Minor's old forenames",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter the minor's old forenames",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Minor's old forenames must be 100 characters or fewer" }
    },
    minorsoldname_text_2: {
      // TODO(welsh): English placeholder until translated.
      label: "Minor's old middle names (optional)",
      // TODO(welsh): English placeholder until translated.
      hint: "You must state any middle names shown on the minor's birth certificate or leave blank if the minor does not have a middle name.",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Minor's old middle names must be 100 characters or fewer" }
    },
    minorsoldname_text_3: {
      // TODO(welsh): English placeholder until translated.
      label: "Minor's old surname",
      // TODO(welsh): English placeholder until translated.
      errorMessage: "Enter the minor's old surname",
      // TODO(welsh): English placeholder until translated.
      errors: { tooLong: "Minor's old surname must be 100 characters or fewer" }
    }
  }
};

export const { GET, POST } = createJourneyPage("minorsoldname", { en, cy });
