import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §4.4.
const en = {
  title: "Applicant's old name in full",
  fields: {
    ajoldname_text_1: {
      label: "Applicant's old forenames",
      errorMessage: "Enter the applicant's old forenames"
    },
    ajoldname_text_2: {
      label: "Applicant's old middle names (optional)",
      hint: "You must state any middle names shown on the applicant's birth certificate or leave blank if the applicant does not have a middle name."
    },
    ajoldname_text_3: {
      label: "Applicant's old surname",
      errorMessage: "Enter the applicant's old surname"
    }
  }
};

const cy = {
  title: "Hen enw llawn y ceisydd",
  fields: {
    ajoldname_text_1: {
      label: "Hen enwau cyntaf y ceisydd",
      errorMessage: "Nodwch hen enwau cyntaf y ceisydd"
    },
    ajoldname_text_2: {
      label: "Hen enwau canol y ceisydd (dewisol)",
      hint: "Rhaid i chi nodi unrhyw enwau canol sydd ar dystysgrif geni'r ceisydd, neu gadewch yn wag os nad oes gan y ceisydd enw canol."
    },
    ajoldname_text_3: {
      label: "Hen gyfenw y ceisydd",
      errorMessage: "Nodwch hen gyfenw y ceisydd"
    }
  }
};

export const { GET, POST } = createJourneyPage("ajoldname", { en, cy });
