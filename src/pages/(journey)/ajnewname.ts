import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §4.4. The captured
// labels keep "(optional)" in the middle-names label, which is the GOV.UK convention for an optional
// field, so it is not a defect to fix.
const en = {
  title: "Applicant's new name in full",
  fields: {
    ajnewname_text_1: {
      label: "Applicant's new forenames",
      hint: "Titles such as Mr, Mrs, Lady or Sir will not be accepted",
      errorMessage: "Enter the applicant's new forenames",
      errors: { tooLong: "Applicant's new forenames must be 100 characters or fewer" }
    },
    ajnewname_text_2: {
      label: "Applicant's new middle names (optional)",
      hint: "If applicable, state any middle name or names in full or leave blank if a middle name is not wanted",
      errors: { tooLong: "Applicant's new middle names must be 100 characters or fewer" }
    },
    ajnewname_text_3: {
      label: "Applicant's new surname",
      errorMessage: "Enter the applicant's new surname",
      errors: { tooLong: "Applicant's new surname must be 100 characters or fewer" }
    }
  }
};

const cy = {
  title: "Enw newydd llawn y ceisydd",
  fields: {
    ajnewname_text_1: {
      label: "Enwau cyntaf newydd y ceisydd",
      hint: "Ni fydd teitlau fel Mr, Mrs, Lady neu Sir yn cael eu derbyn",
      errorMessage: "Nodwch enwau cyntaf newydd y ceisydd",
      errors: { tooLong: "Rhaid i enwau cyntaf newydd y ceisydd fod yn 100 nod neu lai" }
    },
    ajnewname_text_2: {
      label: "Enwau canol newydd y ceisydd (dewisol)",
      hint: "Os yw'n berthnasol, nodwch unrhyw enw canol neu enwau canol yn llawn, neu gadewch yn wag os nad ydych am gael enw canol",
      errors: { tooLong: "Rhaid i enwau canol newydd y ceisydd fod yn 100 nod neu lai" }
    },
    ajnewname_text_3: {
      label: "Cyfenw newydd y ceisydd",
      errorMessage: "Nodwch gyfenw newydd y ceisydd",
      errors: { tooLong: "Rhaid i gyfenw newydd y ceisydd fod yn 100 nod neu lai" }
    }
  }
};

export const { GET, POST } = createJourneyPage("ajnewname", { en, cy });
