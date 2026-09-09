import { createJourneyPage } from "../../journey/journey-page.js";

// Copy is transcribed verbatim from `.business_context/MoJ_forms/journey-map.md` §6.
//
// The field is rendered as `type="tel"` with `autocomplete="tel"` and no numeric rule — spec defect D1
// fixed rather than ported. See the definition in the journey lib for why.
const en = {
  title: "Contact number",
  fields: {
    contacttelephonenumber_number_1: {
      label: "Contact number",
      legendIsPageHeading: true,
      hint: "Enter the contact number of the person submitting this application. We may contact you regarding the application.",
      errorMessage: "Enter a contact telephone number",
      errors: { tooLong: "Contact number must be 30 characters or fewer" }
    }
  }
};

const cy: typeof en = {
  title: "Rhif cyswllt",
  fields: {
    contacttelephonenumber_number_1: {
      label: "Rhif cyswllt",
      legendIsPageHeading: true,
      hint: "Nodwch rif cyswllt y person sy'n cyflwyno'r cais hwn. Efallai y byddwn yn cysylltu â chi ynghylch y cais.",
      errorMessage: "Nodwch rif ffôn cyswllt",
      errors: { tooLong: "Rhaid i'r rhif cyswllt fod yn 30 nod neu lai" }
    }
  }
};

export const { GET, POST } = createJourneyPage("contacttelephonenumber", { en, cy });
